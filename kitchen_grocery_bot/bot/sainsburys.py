#!/usr/bin/env python3
"""sainsburys.py - lets the grocery bot shop at Sainsbury's instead of Tesco.

It answers the same commands, in the same JSON shape, as the Tesco tool (basketeer)
the bot already uses, so the rest of the bot works the same for either shop:

  search <words> [--limit N]          product search (no sign-in needed)
  product <id>                        one product (no sign-in needed)
  favourites [--limit N]              your Sainsbury's favourites
  basket get                          what's in the basket
  basket set <id> <qty>               make a product's quantity <qty> (0 takes it out)
  basket remove <id>                  take a product out
  orders list                         your orders (number, total, slot)
  signin                              sign in BY HAND: open the link in your own browser, sign in on
                                      Sainsbury's own page, then paste back the address it lands on.
                                      The bot never sees or keeps your password.
  signin-url / signin-finish <address>   the same in two steps, for the kitchen page's Settings

It never checks out or pays. Built on pysainsburys (unofficial, Apache-2.0 licence).
Use it inside the container:  docker exec -it grocery-bot sh /app/sainsburys-signin.sh
"""
from __future__ import annotations

import asyncio
import fcntl
import json
import logging
import os
import re
import sys
import tempfile

SESSION = os.environ.get("SB_SESSION") or os.path.expanduser("~/.config/pysainsburys/session.json")
SIGNIN_CMD = "docker exec -it grocery-bot sh /app/sainsburys-signin.sh"
UID = re.compile(r"^\d{4,14}$")


class Unavailable(Exception):
    pass


class NeedSignIn(Exception):
    pass


# ---------------------------------------------------------------- prices and offers
def num(x):
    try:
        v = float(x)
        return v if v == v else None          # NaN check
    except (TypeError, ValueError):
        return None


def price_of(p):
    """{"price": 1.75, "measure": "", ...} -> 1.75"""
    return num(p.get("price")) if isinstance(p, dict) else num(p)


def unit_text(p):
    """{"price": 2.19, "measure": "kg", "measure_amount": 1.0} -> (2.19, "kg")"""
    if not isinstance(p, dict) or num(p.get("price")) is None or not p.get("measure"):
        return None, None
    amt = num(p.get("measure_amount"))
    m = str(p["measure"])
    if amt and amt != 1:
        m = f"{amt:g}{m}"
    return round(num(p["price"]), 2), m


# Sainsbury's offer text comes without pound signs ("Buy 1 for 3" means £3).
MB = re.compile(r"\b(\d+)\s+for\s+(\d+(?:\.\d{1,2})?)\b(?!\s*(?:p|g|kg|ml|l|ltr|litres?)\b)", re.I)


def tidy_strap(text, shelf=None):
    """Add the missing £ so the bot reads offers the same way as Tesco's: "Buy 3 for 5" -> "Buy 3 for £5".
    "3 for 2" stays as it is when it can only mean "pay for 2" (a £2 price would be far too cheap, or dearer than the shelf)."""
    text = re.sub(r"\s+", " ", str(text or "")).strip()

    def rep(m):
        n, raw = int(m.group(1)), m.group(2)
        x = float(raw)
        if "." not in raw and x < n and shelf:
            each = x / n
            if each >= shelf or each < shelf * 0.4:
                return m.group(0)                  # "3 for 2": pay for 2
        return f"{m.group(1)} for £{x:.2f}".replace(".00", "")
    return MB.sub(rep, text)


def map_offers(d):
    """Sainsbury's prices -> the bot's shape.
    Sainsbury's lists the Nectar price as the price, with the normal price in the offer's original_price.
    The bot (like with Clubcard) takes the normal price as the shelf price and the Nectar price as the offer.
    Returns (shelf, promotions)."""
    retail = price_of(d.get("retail_price"))
    nectar = d.get("nectar_price") if isinstance(d.get("nectar_price"), dict) else None
    shelf, promos, price_offer = retail, [], None
    for p in d.get("promotions") or []:
        if not isinstance(p, dict):
            continue
        orig = num(p.get("original_price"))
        group = str(p.get("promo_group") or "simple").lower()
        strap = str(p.get("strap_line") or "").strip()
        base = {"id": str(p.get("promotion_uid") or "") or None, "startDate": p.get("start_date"), "endDate": p.get("end_date"),
                "strapLine": strap or None, "shop": "sainsburys"}
        if group == "simple" and retail is not None and orig is not None and orig > retail + 0.004:
            if p.get("is_nectar"):
                # a Nectar Price: the price shown already has it, so the shelf price is the original one
                if price_offer is None or orig > (shelf or 0):
                    shelf = orig
                    price_offer = {**base, "description": f"£{retail:.2f} Nectar Price", "attributes": ["NECTAR_PRICING"],
                                   "priceAfterDiscount": retail, "priceBeforeDiscount": orig}
            # an ordinary price cut ("was £2, now £1.50") is already in the price, like Tesco's
            continue
        if not strap:
            continue
        text = tidy_strap(strap, retail)
        if p.get("is_nectar") and not re.search(r"nectar", text, re.I):
            text += " Nectar Price"
        promos.append({**base, "description": text, "attributes": ["NECTAR_PRICING"] if p.get("is_nectar") else []})
    if price_offer:
        promos.insert(0, price_offer)
    elif nectar and retail is not None and num(nectar.get("retail_price")) is not None and num(nectar["retail_price"]) < retail - 0.004:
        # a member price with no matching offer line
        n = num(nectar["retail_price"])
        promos.insert(0, {"id": None, "description": f"£{n:.2f} Nectar Price", "attributes": ["NECTAR_PRICING"],
                          "priceAfterDiscount": n, "priceBeforeDiscount": retail, "shop": "sainsburys"})
    return shelf, promos


def brand_of(d):
    b = d.get("brand")
    if isinstance(b, list) and b:
        return str(b[0])
    if isinstance(b, str):
        return b
    a = d.get("attributes") or {}
    v = a.get("brand") if isinstance(a, dict) else None
    return str(v[0]) if isinstance(v, list) and v else ""


def to_item(d):
    """One Sainsbury's product (pysainsburys Product.to_dict()) -> the shape the bot uses for Tesco products."""
    shelf, promos = map_offers(d)
    unit = d.get("original_unit_price") if any("NECTAR_PRICING" in p["attributes"] and p.get("priceBeforeDiscount") for p in promos) else None
    up, uom = unit_text(unit or d.get("unit_price"))
    image = d.get("image_url") or d.get("image") or d.get("image_thumbnail")
    available = bool(d.get("is_available", True)) and shelf is not None
    item = {
        "sku": str(d.get("product_uid") or ""),
        "title": str(d.get("name") or "").strip(),
        "brand": brand_of(d),
        "available": available,
        "price": {"actual": round(shelf, 2), "unitPrice": up, "unitOfMeasure": uom} if shelf is not None else None,
        "promotions": promos,
        "imageUrl": image if isinstance(image, str) and image.startswith("https://") else None,
        "link": d.get("full_url") if isinstance(d.get("full_url"), str) and d["full_url"].startswith("https://") else None,
        "fav": bool(d.get("is_favourite")),
        "shop": "sainsburys",
    }
    if str(d.get("product_type") or "BASIC").upper() not in ("BASIC", ""):
        item["productType"] = d.get("product_type")      # e.g. loose or by-weight items
    return item


def basket_out(b):
    items = []
    for it in b.get("items") or []:
        q = num(it.get("quantity")) or 0
        if q <= 0 or not it.get("product_uid"):
            continue
        items.append({"sku": str(it["product_uid"]), "quantity": int(q) if q == int(q) else q, "title": it.get("name")})
    total = num(b.get("total_price")) or num(b.get("subtotal_price")) or 0
    return {"id": b.get("basket_id"), "guidePrice": round(total, 2), "items": items,
            "savings": num(b.get("savings")), "nectarSavings": num(b.get("nectar_savings")), "shop": "sainsburys"}


def order_out(o):
    return {"orderNo": o.get("order_id"), "id": o.get("order_uid"), "slotStart": o.get("slot_start_time"),
            "slotEnd": o.get("slot_end_time"), "status": o.get("status"), "total": num(o.get("total")),
            "type": o.get("slot_type"), "shop": "sainsburys"}


# ---------------------------------------------------------------- talking to Sainsbury's
def lib():
    try:
        import pysainsburys  # noqa: F401
    except ImportError:
        raise SystemExit("pysainsburys isn't installed in this container (rebuild it: docker compose up -d --build)")
    return pysainsburys


async def write_session(auth):
    """Write the session atomically and readable only by the bot (it holds sign-in tokens)."""
    folder = os.path.dirname(SESSION) or "."
    os.makedirs(folder, mode=0o700, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix=".session-", suffix=".tmp", dir=folder)
    os.close(fd)
    try:
        await auth.save_session_file(tmp)
        os.chmod(tmp, 0o600)
        os.replace(tmp, SESSION)
    finally:
        if os.path.exists(tmp):
            os.remove(tmp)


async def public_client():
    sb = lib()
    return sb.Sainsburys(sb.GOLAuth()), None


async def signed_in_client():
    sb = lib()
    if not os.path.isfile(SESSION):
        raise NeedSignIn()
    auth = await sb.GOLAuth.from_session_file(SESSION)
    return sb.Sainsburys(auth), auth


async def with_client(signed_in, fn):
    lock = None
    if signed_in:
        # one signed-in command at a time: sign-in tokens change as they refresh, so two at once could clash
        os.makedirs(os.path.dirname(SESSION) or ".", mode=0o700, exist_ok=True)
        lock = open(SESSION + ".lock", "w")
        fcntl.flock(lock, fcntl.LOCK_EX)
    try:
        client, auth = await (signed_in_client() if signed_in else public_client())
        try:
            return await fn(client)
        finally:
            try:
                if auth is not None and auth.access_token:
                    await write_session(auth)          # tokens refresh as they go: keep the new ones
            finally:
                await client.close()
    finally:
        if lock:
            fcntl.flock(lock, fcntl.LOCK_UN)
            lock.close()


def arg_limit(args, default):
    if "--limit" in args:
        i = args.index("--limit")
        try:
            n = int(args[i + 1])
        except (IndexError, ValueError):
            n = default
        del args[i:i + 2]
        return max(1, min(n, 200))
    return default


async def cmd_search(args):
    limit = arg_limit(args, 12)
    term = " ".join(args).strip()
    if not term:
        raise SystemExit("search needs some words")

    async def go(c):
        r = await c.search_products(term, page_size=min(max(limit, 1), 48))
        return {"results": [to_item(p.to_dict()) for p in r.products[:limit]], "page": 1, "shop": "sainsburys"}
    return await with_client(False, go)


async def cmd_product(args):
    uid = (args or [""])[0]
    if not UID.match(uid):
        raise SystemExit("product needs a Sainsbury's product number")

    async def go(c):
        return to_item((await c.get_product(uid)).to_dict())
    return await with_client(False, go)


async def cmd_favourites(args):
    limit = arg_limit(args, 200)
    sb = lib()

    async def go(c):
        fav, out, page = sb.Favourites(c.api), [], 1
        while len(out) < limit and page <= 20:
            r = await fav.fetch(page_number=page, page_size=24)
            got = [to_item(p.to_dict()) for p in r.products]
            out.extend(got)
            if len(got) < 24:
                break
            page += 1
        return {"results": [{**x, "fav": True} for x in out[:limit]], "shop": "sainsburys"}
    return await with_client(True, go)


def line_for(basket, uid):
    for it in basket.items:
        if str(it.product_uid) == uid and (it.quantity or 0) > 0:
            return it
    return None


def unavailable_text(e):
    return bool(re.search(r"unavailable|not available|out of stock|no longer|cannot be added|can't be added|not sold|restricted", str(e), re.I))


async def cmd_basket(args):
    sb = lib()
    sub = (args or ["get"])[0]

    async def go(c):
        bk = sb.BasketAccess(c.api)
        if sub in ("get", "show"):
            return basket_out((await bk.fetch()).to_dict())
        uid = args[1] if len(args) > 1 else ""
        if not UID.match(uid):
            raise SystemExit(f"basket {sub} needs a Sainsbury's product number")
        current = await bk.fetch(calculate=False)
        line = line_for(current, uid)
        if sub in ("remove", "del", "delete"):
            if line:
                await bk.remove(uid, item_uid=line.item_uid)
            return {"ok": True}
        if sub != "set":
            raise SystemExit("basket commands: get, set <id> <qty>, remove <id>")
        try:
            qty = float(args[2])
        except (IndexError, ValueError):
            raise SystemExit("basket set needs a quantity")
        if qty <= 0:
            if line:
                await bk.remove(uid, item_uid=line.item_uid)
            return {"ok": True}
        try:
            if line:
                after = await bk.set_quantity(uid, qty, item_uid=line.item_uid)
            else:
                after = await bk.add(uid, qty)
        except Exception as e:  # noqa: BLE001
            status = getattr(e, "status", None)
            # a refusal for this product (not sign-in, not "slow down"): let the bot try its next choice
            if unavailable_text(e) or (isinstance(status, int) and 400 <= status < 500 and status not in (401, 403, 429)):
                raise Unavailable(uid) from None
            raise
        if not line_for(after, uid):
            raise Unavailable(uid)                 # Sainsbury's took the request but didn't add it
        return {"ok": True}
    return await with_client(True, go)


async def cmd_orders(args):
    sb = lib()

    async def go(c):
        r = await sb.Orders(c.api).fetch(page_size=20)
        return {"orders": [order_out(o.to_dict()) for o in r.orders], "shop": "sainsburys"}
    return await with_client(True, go)


async def cmd_signin(_args):
    """By hand only: the person signs in on Sainsbury's own page in their own browser."""
    sb = lib()
    auth = sb.GOLAuth()
    try:
        url = await auth.send_login_request()
        print("\nSign in to Sainsbury's by hand\n")
        print("1. Open this link in the web browser on your PC or Mac (copy all of it, it's one line):\n")
        print(url + "\n")
        print("2. Sign in on Sainsbury's own page as you normally would.")
        print("3. The page it ends on may look blank or show an error. That's fine.")
        print("   Straight away, copy the whole address from the browser's address bar.")
        print("   It starts with https://www.sainsburys.co.uk/gol-ui/oauth/redirect?code=\n")
        redirect = input("4. Paste that address here and press Enter: ").strip()
        if "code=" not in redirect:
            raise SystemExit("That doesn't look like the address after signing in (it needs code= in it). Run the sign-in again.")
        try:
            await auth.finish_login(redirect)
        except Exception as e:  # noqa: BLE001
            raise SystemExit(f"Sainsbury's didn't accept that sign-in ({type(e).__name__}). The code only works once and only for a "
                             "minute or so: run the sign-in again and paste the address straight away.") from None
        await write_session(auth)
        print("\nSigned in to Sainsbury's. The bot can fill your basket now (it never checks out or pays).")
        return None
    finally:
        await auth.close()


PENDING = SESSION[:-5] + ".pending.json" if SESSION.endswith(".json") else SESSION + ".pending"


async def cmd_signin_url(_args):
    """Step 1 of the by-hand sign-in from the kitchen page: the link, plus the one-time key kept for step 2."""
    sb = lib()
    auth = sb.GOLAuth()
    try:
        url = await auth.send_login_request()
        folder = os.path.dirname(PENDING) or "."
        os.makedirs(folder, mode=0o700, exist_ok=True)
        await auth.save_pending_login(PENDING)
        os.chmod(PENDING, 0o600)
        return {"url": url}
    finally:
        await auth.close()


async def cmd_signin_finish(args):
    """Step 2: the address the Sainsbury's page ended on."""
    sb = lib()
    redirect = (args or [""])[0].strip()
    if "code=" not in redirect:
        raise SystemExit("That doesn't look like the address after signing in (it needs code= in it).")
    if not os.path.isfile(PENDING):
        raise SystemExit("Start the sign-in again: the link has expired.")
    auth = await sb.GOLAuth.from_pending_login_file(PENDING)
    try:
        try:
            await auth.finish_login(redirect)
        except Exception as e:  # noqa: BLE001
            raise SystemExit(f"Sainsbury's didn't accept that sign-in ({type(e).__name__}). The code only works once and only for a "
                             "minute or so: start again and paste the address straight away.") from None
        await write_session(auth)
        return {"ok": True}
    finally:
        await auth.close()
        if os.path.exists(PENDING):
            os.remove(PENDING)


COMMANDS = {"search": cmd_search, "product": cmd_product, "favourites": cmd_favourites, "basket": cmd_basket,
            "orders": cmd_orders, "signin": cmd_signin, "signin-url": cmd_signin_url, "signin-finish": cmd_signin_finish}


def main(argv):
    if not argv or argv[0] not in COMMANDS:
        print(__doc__, file=sys.stderr)
        return 2
    cmd, args = argv[0], list(argv[1:])
    logging.getLogger("pysainsburys").setLevel(logging.ERROR)     # our own one-line messages instead
    if cmd == "orders" and args and args[0] == "list":
        args = args[1:]
    try:
        out = asyncio.run(COMMANDS[cmd](args))
    except NeedSignIn:
        print(f"AuthExpiredError: not signed in to Sainsbury's. Sign in by hand: {SIGNIN_CMD}", file=sys.stderr)
        return 1
    except Unavailable as e:
        print(f"Error: Unavailable for your slot (Sainsbury's product {e})", file=sys.stderr)
        return 1
    except SystemExit as e:
        if isinstance(e.code, str):
            print(e.code, file=sys.stderr)
            return 1
        raise
    except KeyboardInterrupt:
        return 130
    except Exception as e:  # noqa: BLE001
        name = type(e).__name__
        status = getattr(e, "status", None)
        if name in ("SessionRequiredError", "ExpiredAccessTokenError", "InvalidGrantError", "LoginRequiredError",
                    "BrowserLoginRequiredError", "CommerceSessionError") or status == 401:
            print(f"AuthExpiredError: Sainsbury's sign-in has expired. Sign in by hand: {SIGNIN_CMD}", file=sys.stderr)
        elif status == 429:
            print("RateLimited: Sainsbury's asked us to slow down (429)", file=sys.stderr)
        else:
            msg = re.sub(r"\s+", " ", str(e))[:300]
            print(f"Error: Sainsbury's {cmd} failed: {name}: {msg}", file=sys.stderr)
        return 1
    if out is not None:
        sys.stdout.write(json.dumps(out, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
