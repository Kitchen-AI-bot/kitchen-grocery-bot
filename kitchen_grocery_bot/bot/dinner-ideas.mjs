// Approximate total minutes, including preparation. The planner writes the
// full recipe only when a dinner is selected for the week.
const groups = {
  "Quick teas": "15 Pesto chicken flatbreads|20 Garlic prawn spaghetti|15 Cheesy bean quesadillas|20 Lemon tuna couscous|15 Mushroom and spinach omelette|20 Honey mustard chicken wraps",
  "One pan": "35 Chicken and leek orzo|30 Smoky sausage and white beans|25 Lemon salmon with peas|35 Paprika chicken and rice|25 Tomato and butter bean gnocchi|40 Pork chops with apples and sage",
  "Air fryer": "25 Crispy chicken goujons and wedges|20 Lemon pepper salmon bites|30 Sausage and potato hash|20 Halloumi and pepper skewers|30 Cajun chicken thighs and corn|25 Parmesan cod and green beans",
  "Takeaway night": "40 Chicken shawarma pittas|30 Crispy chilli beef bowls|35 Chicken tikka naan pizzas|25 Smash burgers with burger sauce|35 Salt and pepper chicken chips|30 Lamb kofta wraps with garlic yoghurt",
  "British classics": "55 Chicken and leek pie|45 Bangers with onion gravy and mash|50 Toad in the hole with peas|60 Beef cobbler with cheddar scones|40 Corned beef hash and fried eggs|55 Smoked haddock fish pie",
  "Sunday favourites": "90 Roast chicken with lemon stuffing|100 Roast pork with apple sauce|75 Mustard glazed gammon and roast potatoes|90 Roast beef with Yorkshire puddings|65 Mushroom and chestnut Wellington|105 Rosemary roast lamb and carrots",
  "Italian": "30 Sausage and fennel rigatoni|25 Lemon ricotta linguine|45 Chicken parmigiana and salad|35 Courgette and pea risotto|40 Spinach and ricotta cannelloni|30 Beef meatballs in tomato sauce",
  "Mexican": "25 Fish tacos with lime slaw|35 Chicken enchiladas with salsa|25 Black bean burrito bowls|30 Beef fajita rice skillet|25 Sweetcorn and chicken tostadas|35 Pulled mushroom nachos",
  "Indian": "35 Butter chicken and basmati rice|30 Chickpea and spinach curry|40 Chicken biryani with raita|30 Lamb keema with peas|25 Red lentil dhal and naan|30 Paneer jalfrezi and rice",
  "Chinese": "25 Beef and broccoli in black bean sauce|25 Chicken chow mein|20 Egg fried rice with prawns|30 Sweet and sour pork|25 Hoisin duck pancakes|25 Ginger and spring onion chicken",
  "Thai": "30 Thai green chicken curry|25 Pad Thai with prawns|20 Thai basil pork rice bowls|35 Thai red squash curry|30 Chicken satay noodle salad|35 Thai fish cakes with cucumber salad",
  "Japanese": "25 Teriyaki chicken rice bowls|25 Miso salmon with greens|30 Chicken ramen with egg|20 Beef udon stir fry|30 Tofu katsu and rice|25 Yakitori chicken skewers",
  "Greek": "35 Chicken souvlaki with lemon potatoes|25 Halloumi gyros with tzatziki|50 Lamb moussaka|30 Greek turkey meatballs and orzo|30 Prawn saganaki with crusty bread|40 Feta and tomato traybake",
  "Spanish": "40 Chicken and chorizo paella|35 Spanish tortilla with tomato salad|30 Garlic prawns and patatas bravas|35 Smoky Spanish butter bean stew|40 Spanish meatballs with saffron rice|45 Paprika pork and potato bake",
  "Korean": "25 Korean beef bulgogi bowls|30 Gochujang chicken wraps|25 Kimchi fried rice and egg|35 Korean crispy chicken rice bowls|30 Vegetable bibimbap|25 Sesame pork and cabbage noodles",
  "Middle Eastern": "35 Beef kofta with herby couscous|25 Falafel wraps with tahini|40 Chicken shawarma rice bowls|35 Spiced lamb flatbreads|30 Shakshuka and warm pittas|40 Sumac chicken with roasted cauliflower",
  "Caribbean": "40 Jerk chicken with rice and peas|35 Caribbean coconut fish stew|40 Jamaican chicken curry|35 Jerk pork with pineapple salsa|30 Caribbean chickpea curry|25 Jerk prawns and mango rice",
  "Meat-free": "30 Sweet potato and black bean chilli|40 Lentil shepherd’s pie|25 Crispy tofu and peanut noodles|30 Mushroom stroganoff and rice|35 Aubergine and chickpea tagine|35 Broccoli and cheddar pasta bake",
  "Budget favourites": "20 Beans on toast with poached eggs|30 Tuna and sweetcorn pasta bake|35 Sausage and lentil casserole|25 Bacon and cabbage bubble and squeak|25 Tomato lentil pasta|30 Jacket potatoes with cheesy beans",
  "Family favourites": "30 Build your own mini pizzas|35 Cheeseburger pasta bake|30 Crispy fish finger wraps|25 Chicken and sweetcorn fried rice|30 Turkey burgers and rainbow slaw|35 Macaroni cheese with crispy breadcrumbs"
};
export const dinners=Object.entries(groups).flatMap(([group,list])=>list.split('|').map(line=>{
  const [time,...words]=line.split(' ');
  return {group,minutes:Number(time),name:words.join(' ')};
}));
export const newThemes={
  spanish:{name:"Spanish",examples:"paella, tortilla, patatas bravas",sides:"tomato salad, crusty bread",re:"spanish|paella|tortilla|bravas|chorizo|alb[oó]ndigas"},
  korean:{name:"Korean",examples:"bulgogi, bibimbap, gochujang chicken",sides:"cucumber salad, rice",re:"korean|bulgogi|bibimbap|kimchi|gochujang|japchae"},
  middleeast:{name:"Middle Eastern",examples:"shawarma, kofta, falafel",sides:"pitta, hummus",re:"middle eastern|shawarma|kofta|falafel|sumac|shakshuka|tahini"},
  moroccan:{name:"Moroccan",examples:"chicken tagine, spiced lamb couscous",sides:"flatbread, carrot salad",re:"moroccan|tagine|harissa|ras el hanout|couscous"},
  vietnamese:{name:"Vietnamese",examples:"pho, banh mi, lemongrass chicken",sides:"pickled carrots, cucumber",re:"vietnamese|pho\\b|banh mi|lemongrass|rice paper"},
  turkish:{name:"Turkish",examples:"pide, kofte, chicken shish",sides:"bulgur, tomato salad",re:"turkish|shish|pide|k[oö]fte|doner|kebab"}
};

export const menuStyles = {
  balanced:"Use a mix of familiar meals and new ideas.",
  explore:"Try at least three less familiar dishes from different cuisines, using accessible supermarket ingredients.",
  quick:"Prefer meals ready in 30 minutes or less on weekdays, with minimal washing up.",
  value:"Prefer lower-cost meals. Reuse packs of fresh ingredients across different meals without repeating dishes.",
  tray:"Prefer one-pot meals and traybakes on weekdays to keep washing up to a minimum.",
  favourites:"Prefer highly rated family favourites outside the repeat gap, plus a few similar new dishes."
};

// Check the displayed meal against both the receipt and the working plan.
export function ideaConflict(body, receipt, plan, today, choices) {
  if (!choices.some(x => x.name === body.idea)) return "That dinner is no longer available.";
  if (!["basket","list"].includes(receipt?.status)) return "This shop is closed. Request a dinner for next week instead.";
  const meal = receipt.meals.find(m => m.date === body.date);
  const current = plan?.meals?.find(m => m.day === meal?.dow);
  if (!meal || !current || receipt.week_start !== plan.week_start ||
      meal.name !== body.before || current.name !== body.before)
    return "The menu changed. Refresh the kitchen and choose again.";
  if (meal.date < today || meal.away || meal.christmas || meal.leftovers_of)
    return "Pick an upcoming cooking night.";
  if (plan.meals.some(m => m.name.toLowerCase() === body.idea.toLowerCase()))
    return "That dinner is already on the menu.";
  return null;
}
