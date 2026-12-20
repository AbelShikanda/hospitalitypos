import { hashPin } from "@hpos/auth";
import { ulid } from "ulid";
import type { Kysely } from "kysely";
import type { Database } from "./schema.js";

const SAMPLE_PIN = "1234";

const STAFF = [
  { name: "Sample Manager", role: "manager" },
  { name: "Sample Cashier", role: "cashier" },
  { name: "Sample Waiter", role: "waiter" },
  { name: "Sample Kitchen", role: "kitchen" },
  { name: "Sample Housekeeping", role: "housekeeping" },
] as const;

const MENU = [
  {
    category: "Chicken",
    sort: 1,
    items: [
      {
        name: "Wet Fried / Stewed Chicken",
        description: "Chicken simmered in a rich tomato and onion stew",
        price: 50000,
        course: "main",
        station: "kitchen",
      },
      {
        name: "Dry Fried / Pan Fried Chicken",
        description: "Chicken pan fried with onions until golden",
        price: 50000,
        course: "main",
        station: "kitchen",
      },
      {
        name: "Boiled Kuku",
        description: "Tender boiled chicken served with onions",
        price: 45000,
        course: "main",
        station: "kitchen",
      },
      {
        name: "Full Kienyeji Chicken",
        description: "Whole free-range chicken, fried or stewed",
        price: 200000,
        course: "main",
        station: "kitchen",
      },
    ],
  },
  {
    category: "Broiler",
    sort: 2,
    items: [
      {
        name: "Wet / Stewed Broiler",
        description: "Broiler chicken simmered in tomato and onion stew",
        price: 45000,
        course: "main",
        station: "kitchen",
      },
      {
        name: "Dry Fry Broiler",
        description: "Broiler chicken dry fried with onions",
        price: 45000,
        course: "main",
        station: "kitchen",
      },
    ],
  },
  {
    category: "Fish",
    sort: 3,
    items: [
      {
        name: "Wet Fried Fish",
        description: "Whole fish simmered in tomato and onion sauce",
        price: 70000,
        course: "main",
        station: "kitchen",
      },
      {
        name: "Dry Fry Fish",
        description: "Whole fish deep fried until crisp",
        price: 70000,
        course: "main",
        station: "kitchen",
      },
      {
        name: "Fish Fillet",
        description: "Pan fried fish fillet",
        price: 80000,
        course: "main",
        station: "kitchen",
      },
      {
        name: "Fish in Coconut Sauce",
        description: "Fish simmered in a creamy coconut sauce",
        price: 80000,
        course: "main",
        station: "kitchen",
      },
    ],
  },
  {
    category: "Pork",
    sort: 4,
    items: [
      {
        name: "Pork Chops",
        description: "Grilled pork chops with spices",
        price: 110000,
        course: "main",
        station: "kitchen",
      },
      {
        name: "Pan Fried Pork (¼)",
        description: "Quarter portion of pan fried pork",
        price: 45000,
        course: "main",
        station: "kitchen",
      },
      {
        name: "Pork Ribs",
        description: "Spiced grilled pork ribs",
        price: 110000,
        course: "main",
        station: "kitchen",
      },
      {
        name: "Marinated Pork (¼)",
        description: "Quarter portion of honey marinated pork",
        price: 45000,
        course: "main",
        station: "kitchen",
      },
      {
        name: "Marinated Pork (½)",
        description: "Half portion of honey marinated pork",
        price: 90000,
        course: "main",
        station: "kitchen",
      },
    ],
  },
  {
    category: "Beef",
    sort: 5,
    items: [
      {
        name: "Stewed Beef (¼)",
        description: "Quarter portion of beef stew",
        price: 40000,
        course: "main",
        station: "kitchen",
      },
      {
        name: "Boiled Beef (¼)",
        description: "Quarter portion of boiled beef",
        price: 40000,
        course: "main",
        station: "kitchen",
      },
      {
        name: "Fried Beef (¼)",
        description: "Quarter portion of fried beef",
        price: 40000,
        course: "main",
        station: "kitchen",
      },
      {
        name: "Beef Goulash",
        description: "Beef goulash with peppers and spices",
        price: 50000,
        course: "main",
        station: "kitchen",
      },
    ],
  },
  {
    category: "Mbuzi",
    sort: 6,
    items: [
      {
        name: "Pan Fried Mbuzi (¼)",
        description: "Quarter portion of pan fried goat meat",
        price: 45000,
        course: "main",
        station: "kitchen",
      },
      {
        name: "Wet Fried Mbuzi (¼)",
        description: "Quarter portion of goat meat in tomato stew",
        price: 45000,
        course: "main",
        station: "kitchen",
      },
      {
        name: "Boiled Mbuzi (½)",
        description: "Half portion of boiled goat meat",
        price: 45000,
        course: "main",
        station: "kitchen",
      },
      {
        name: "Tumbukiza Mbuzi (½)",
        description: "Half portion of goat meat tumbukiza",
        price: 90000,
        course: "main",
        station: "kitchen",
      },
    ],
  },
  {
    category: "Choma Zone",
    sort: 7,
    items: [
      {
        name: "Mbuzi Choma (½)",
        description: "Charcoal-grilled half portion of goat meat",
        price: 100000,
        course: "main",
        station: "kitchen",
      },
      {
        name: "Kuku Choma (½)",
        description: "Charcoal-grilled half chicken",
        price: 100000,
        course: "main",
        station: "kitchen",
      },
      {
        name: "Beef Choma (½)",
        description: "Charcoal-grilled half portion of beef",
        price: 90000,
        course: "main",
        station: "kitchen",
      },
    ],
  },
  {
    category: "Accompaniments",
    sort: 8,
    items: [
      {
        name: "White Ugali",
        description: "White maize ugali",
        price: 5000,
        course: "main",
        station: "kitchen",
      },
      {
        name: "Brown Ugali",
        description: "Brown ugali",
        price: 8000,
        course: "main",
        station: "kitchen",
      },
      {
        name: "Green Grams",
        description: "Stewed green grams",
        price: 15000,
        course: "main",
        station: "kitchen",
      },
      {
        name: "Plain Rice",
        description: "Steamed white rice",
        price: 10000,
        course: "main",
        station: "kitchen",
      },
      {
        name: "Vegetable Rice",
        description: "Rice with mixed vegetables",
        price: 15000,
        course: "main",
        station: "kitchen",
      },
      {
        name: "Beef Pilau",
        description: "Spiced rice with beef",
        price: 30000,
        course: "main",
        station: "kitchen",
      },
      {
        name: "Plain Pilau",
        description: "Spiced pilau rice",
        price: 15000,
        course: "main",
        station: "kitchen",
      },
      {
        name: "Plain Biryani",
        description: "Spiced biryani rice",
        price: 35000,
        course: "main",
        station: "kitchen",
      },
      {
        name: "Chicken Biryani",
        description: "Spiced biryani rice with chicken",
        price: 80000,
        course: "main",
        station: "kitchen",
      },
      {
        name: "Potato Wedges",
        description: "Seasoned fried potato wedges",
        price: 20000,
        course: "main",
        station: "kitchen",
      },
      {
        name: "Bhajia",
        description: "Spiced potato bhajia",
        price: 30000,
        course: "main",
        station: "kitchen",
      },
      {
        name: "Roasted Potato",
        description: "Roasted potatoes",
        price: 25000,
        course: "main",
        station: "kitchen",
      },
      {
        name: "Matoke",
        description: "Cooked matoke",
        price: 15000,
        course: "main",
        station: "kitchen",
      },
      {
        name: "Yellow Beans",
        description: "Stewed yellow beans",
        price: 20000,
        course: "main",
        station: "kitchen",
      },
      {
        name: "Githeri",
        description: "Maize and beans",
        price: 20000,
        course: "main",
        station: "kitchen",
      },
      {
        name: "Egg Curry",
        description: "Boiled eggs in tomato curry",
        price: 20000,
        course: "main",
        station: "kitchen",
      },
    ],
  },
  {
    category: "Bites",
    sort: 9,
    items: [
      {
        name: "Chicken Nuggets",
        description: "Crispy chicken nuggets",
        price: 30000,
        course: "starter",
        station: "kitchen",
      },
      {
        name: "Drumsticks",
        description: "Fried chicken drumsticks",
        price: 40000,
        course: "starter",
        station: "kitchen",
      },
      {
        name: "Chicken Wings",
        description: "Fried chicken wings",
        price: 40000,
        course: "starter",
        station: "kitchen",
      },
      {
        name: "Sliced Pizza",
        description: "A slice of pizza",
        price: 10000,
        course: "starter",
        station: "kitchen",
      },
    ],
  },
  {
    category: "Pizza",
    sort: 10,
    items: [
      {
        name: "Chicken Pizza (Medium)",
        description: "Medium chicken pizza",
        price: 80000,
        course: "main",
        station: "kitchen",
      },
      {
        name: "Chicken Pizza (Large)",
        description: "Large chicken pizza",
        price: 150000,
        course: "main",
        station: "kitchen",
      },
      {
        name: "Beef Pizza (Medium)",
        description: "Medium beef pizza",
        price: 70000,
        course: "main",
        station: "kitchen",
      },
      {
        name: "Beef Pizza (Large)",
        description: "Large beef pizza",
        price: 140000,
        course: "main",
        station: "kitchen",
      },
      {
        name: "Hawaii Pizza (Medium)",
        description: "Medium ham and pineapple pizza",
        price: 100000,
        course: "main",
        station: "kitchen",
      },
      {
        name: "Hawaii Pizza (Large)",
        description: "Large ham and pineapple pizza",
        price: 200000,
        course: "main",
        station: "kitchen",
      },
      {
        name: "Vegetarian / Peri-peri Pizza (Medium)",
        description: "Medium vegetarian or peri-peri pizza",
        price: 70000,
        course: "main",
        station: "kitchen",
      },
      {
        name: "Vegetarian / Peri-peri Pizza (Large)",
        description: "Large vegetarian or peri-peri pizza",
        price: 140000,
        course: "main",
        station: "kitchen",
      },
    ],
  },
  {
    category: "Others",
    sort: 11,
    items: [
      {
        name: "Managu",
        description: "Traditional managu greens",
        price: 10000,
        course: "main",
        station: "kitchen",
      },
      {
        name: "Kales",
        description: "Sauteed kales",
        price: 5000,
        course: "main",
        station: "kitchen",
      },
      {
        name: "Cabbage",
        description: "Sauteed cabbage",
        price: 5000,
        course: "main",
        station: "kitchen",
      },
      {
        name: "Kienyeji Greens",
        description: "Assorted traditional greens",
        price: 10000,
        course: "main",
        station: "kitchen",
      },
    ],
  },
  {
    category: "Matumbo",
    sort: 12,
    items: [
      {
        name: "Fried / Stewed Matumbo",
        description: "Tripe fried or stewed",
        price: 20000,
        course: "main",
        station: "kitchen",
      },
      {
        name: "Dry Fry Matumbo",
        description: "Tripe dry fried with onions",
        price: 25000,
        course: "main",
        station: "kitchen",
      },
    ],
  },
  {
    category: "Breakfast",
    sort: 13,
    items: [
      {
        name: "Full Breakfast",
        description:
          "Tea of choice, sausage, two eggs, juice, toast and African snacks",
        price: 90000,
        course: "main",
        station: "kitchen",
      },
      {
        name: "Half Breakfast",
        description: "One sausage, one egg, juice or fruit and tea of choice",
        price: 55000,
        course: "main",
        station: "kitchen",
      },
      {
        name: "Breakfast Combo",
        description: "Two mandazi, sausage and omelette",
        price: 40000,
        course: "main",
        station: "kitchen",
      },
    ],
  },
  {
    category: "Beverages",
    sort: 14,
    items: [
      {
        name: "African Tea",
        description: "Kenyan tea with milk",
        price: 20000,
        course: "drink",
        station: "bar",
      },
      {
        name: "Porridge",
        description: "Hot porridge",
        price: 20000,
        course: "drink",
        station: "bar",
      },
      {
        name: "Black Tea",
        description: "Tea without milk",
        price: 15000,
        course: "drink",
        station: "bar",
      },
      {
        name: "Ginger Tea",
        description: "Tea with fresh ginger",
        price: 20000,
        course: "drink",
        station: "bar",
      },
      {
        name: "Masala Tea",
        description: "Spiced masala tea",
        price: 20000,
        course: "drink",
        station: "bar",
      },
      {
        name: "Dawa",
        description: "Honey, lemon and ginger drink",
        price: 20000,
        course: "drink",
        station: "bar",
      },
      {
        name: "Cappuccino / Latte / Americano",
        description: "Coffee of choice",
        price: 30000,
        course: "drink",
        station: "bar",
      },
    ],
  },
  {
    category: "Cold Drinks",
    sort: 15,
    items: [
      {
        name: "Soda",
        description: "Chilled soda",
        price: 10000,
        course: "drink",
        station: "bar",
      },
      {
        name: "Fresh Juice",
        description: "Fresh seasonal juice",
        price: 20000,
        course: "drink",
        station: "bar",
      },
      {
        name: "Dasani Water (300 ml)",
        description: "Bottled water 300 ml",
        price: 10000,
        course: "drink",
        station: "bar",
      },
      {
        name: "Dasani Water (1 Litre)",
        description: "Bottled water 1 litre",
        price: 20000,
        course: "drink",
        station: "bar",
      },
      {
        name: "Milkshake",
        description: "Creamy milkshake",
        price: 25000,
        course: "drink",
        station: "bar",
      },
      {
        name: "Ice Cream",
        description: "Scoop of ice cream",
        price: 30000,
        course: "dessert",
        station: "bar",
      },
      {
        name: "Cold Fresh Milk",
        description: "Chilled fresh milk",
        price: 25000,
        course: "drink",
        station: "bar",
      },
    ],
  },
  {
    category: "Snacks",
    sort: 16,
    items: [
      {
        name: "Samosa",
        description: "Crisp beef samosa",
        price: 25000,
        course: "starter",
        station: "kitchen",
      },
      {
        name: "Sausages",
        description: "Two sausages",
        price: 20000,
        course: "starter",
        station: "kitchen",
      },
      {
        name: "Smokies",
        description: "Smoked sausage",
        price: 15000,
        course: "starter",
        station: "kitchen",
      },
      {
        name: "Kebab",
        description: "Grilled kebab",
        price: 15000,
        course: "starter",
        station: "kitchen",
      },
      {
        name: "Bacon",
        description: "Bacon portion",
        price: 25000,
        course: "starter",
        station: "kitchen",
      },
      {
        name: "Chapati (2)",
        description: "Two chapatis",
        price: 20000,
        course: "starter",
        station: "kitchen",
      },
      {
        name: "Mandazi (2)",
        description: "Two mandazi",
        price: 15000,
        course: "starter",
        station: "kitchen",
      },
      {
        name: "Nduma (2)",
        description: "Two boiled nduma",
        price: 15000,
        course: "starter",
        station: "kitchen",
      },
      {
        name: "Spring Rolls",
        description: "Crispy spring rolls",
        price: 20000,
        course: "starter",
        station: "kitchen",
      },
      {
        name: "Meat Pie",
        description: "Beef meat pie",
        price: 25000,
        course: "starter",
        station: "kitchen",
      },
      {
        name: "Chicken Pie",
        description: "Chicken pie",
        price: 30000,
        course: "starter",
        station: "kitchen",
      },
      {
        name: "Plain Chips",
        description: "Fried potato chips",
        price: 15000,
        course: "starter",
        station: "kitchen",
      },
    ],
  },
  {
    category: "Salads",
    sort: 17,
    items: [
      {
        name: "Vegetable Salad",
        description: "Fresh vegetable salad",
        price: 15000,
        course: "starter",
        station: "kitchen",
      },
      {
        name: "Fruit Salad",
        description: "Fresh fruit salad",
        price: 20000,
        course: "dessert",
        station: "kitchen",
      },
      {
        name: "Kachumbari",
        description: "Tomato, onion and cucumber salad",
        price: 15000,
        course: "starter",
        station: "kitchen",
      },
    ],
  },
  {
    category: "Kids Food",
    sort: 18,
    items: [
      {
        name: "Garnished Fries (with Sliced Sausage)",
        description: "Fries topped with sliced sausage",
        price: 15000,
        course: "main",
        station: "kitchen",
      },
    ],
  },
  {
    category: "Platters",
    sort: 19,
    items: [
      {
        name: "Platter for Two",
        description:
          "Half beef, chapati, fries, ugali, greens and soup",
        price: 120000,
        course: "main",
        station: "kitchen",
      },
      {
        name: "Platter for Five",
        description:
          "Half beef, half kuku, fries, chapati, ugali, greens, pilau, soup, kachumbari and wedges",
        price: 400000,
        course: "main",
        station: "kitchen",
      },
    ],
  },
  {
    category: "Eggs",
    sort: 20,
    items: [
      {
        name: "Plain Omelette",
        description: "Plain two-egg omelette",
        price: 15000,
        course: "starter",
        station: "kitchen",
      },
      {
        name: "Spanish Omelette",
        description: "Omelette with tomato and onion",
        price: 20000,
        course: "starter",
        station: "kitchen",
      },
      {
        name: "Sun Side Up (1 Egg)",
        description: "Single sunny side up egg",
        price: 15000,
        course: "starter",
        station: "kitchen",
      },
      {
        name: "Fried Eggs",
        description: "Two fried eggs",
        price: 15000,
        course: "starter",
        station: "kitchen",
      },
      {
        name: "Scrambled Eggs",
        description: "Creamy scrambled eggs",
        price: 20000,
        course: "starter",
        station: "kitchen",
      },
      {
        name: "Poached Eggs",
        description: "Two poached eggs",
        price: 15000,
        course: "starter",
        station: "kitchen",
      },
      {
        name: "Boiled Eggs",
        description: "Two boiled eggs",
        price: 15000,
        course: "starter",
        station: "kitchen",
      },
    ],
  },
] as const;



const AREAS = [
  { name: "Main Hall", sort: 1 },
  { name: "Terrace", sort: 2 },
  { name: "Bar", sort: 3 },
] as const;

const TABLES = [
  { area: "Main Hall", name: "T1", seats: 4 },
  { area: "Main Hall", name: "T2", seats: 4 },
  { area: "Main Hall", name: "T3", seats: 4 },
  { area: "Main Hall", name: "T4", seats: 4 },
  { area: "Main Hall", name: "T5", seats: 6 },
  { area: "Terrace", name: "P1", seats: 4 },
  { area: "Terrace", name: "P2", seats: 4 },
  { area: "Terrace", name: "P3", seats: 4 },
  { area: "Bar", name: "B1", seats: 2 },
  { area: "Bar", name: "B2", seats: 2 },
] as const;

const STOCK = [
  { name: "Beef", unit: "g", quantity: 20000, par: 5000, cost: 80 },
  { name: "Goat meat", unit: "g", quantity: 15000, par: 4000, cost: 90 },
  { name: "Pork", unit: "g", quantity: 12000, par: 3000, cost: 70 },
  { name: "Pork chops", unit: "g", quantity: 8000, par: 2000, cost: 90 },
  { name: "Pork ribs", unit: "g", quantity: 8000, par: 2000, cost: 85 },
  { name: "Chicken", unit: "g", quantity: 20000, par: 5000, cost: 60 },
  { name: "Kienyeji chicken", unit: "pcs", quantity: 10, par: 3, cost: 180000 },
  { name: "Fish", unit: "pcs", quantity: 30, par: 10, cost: 50000 },
  { name: "Fish fillet", unit: "g", quantity: 5000, par: 1000, cost: 70 },
  { name: "Matumbo", unit: "g", quantity: 5000, par: 1000, cost: 40 },
  { name: "White ugali flour", unit: "g", quantity: 20000, par: 5000, cost: 10 },
  { name: "Brown ugali flour", unit: "g", quantity: 10000, par: 3000, cost: 12 },
  { name: "Rice", unit: "g", quantity: 20000, par: 5000, cost: 20 },
  { name: "Green grams", unit: "g", quantity: 5000, par: 1500, cost: 30 },
  { name: "Yellow beans", unit: "g", quantity: 5000, par: 1500, cost: 25 },
  { name: "Maize", unit: "g", quantity: 10000, par: 3000, cost: 8 },
  { name: "Beans", unit: "g", quantity: 10000, par: 3000, cost: 15 },
  { name: "Potatoes", unit: "g", quantity: 30000, par: 8000, cost: 8 },
  { name: "Matoke", unit: "g", quantity: 5000, par: 1000, cost: 10 },
  { name: "Wheat flour", unit: "g", quantity: 10000, par: 3000, cost: 12 },
  { name: "Chapati", unit: "pcs", quantity: 60, par: 20, cost: 2000 },
  { name: "Mandazi", unit: "pcs", quantity: 60, par: 20, cost: 1500 },
  { name: "Bread slices", unit: "pcs", quantity: 100, par: 30, cost: 500 },
  { name: "Pizza base", unit: "pcs", quantity: 40, par: 15, cost: 25000 },
  { name: "Pizza sauce", unit: "ml", quantity: 3000, par: 1000, cost: 20 },
  { name: "Coconut milk", unit: "ml", quantity: 3000, par: 1000, cost: 30 },
  { name: "Tomatoes", unit: "g", quantity: 8000, par: 2000, cost: 8 },
  { name: "Onions", unit: "g", quantity: 8000, par: 2000, cost: 7 },
  { name: "Cabbage", unit: "g", quantity: 5000, par: 1500, cost: 5 },
  { name: "Kales", unit: "g", quantity: 5000, par: 1500, cost: 5 },
  { name: "Managu", unit: "g", quantity: 3000, par: 1000, cost: 8 },
  { name: "Kienyeji greens", unit: "g", quantity: 3000, par: 1000, cost: 8 },
  { name: "Mixed vegetables", unit: "g", quantity: 10000, par: 3000, cost: 10 },
  { name: "Cucumber", unit: "g", quantity: 3000, par: 1000, cost: 8 },
  { name: "Pineapple", unit: "g", quantity: 5000, par: 1500, cost: 10 },
  { name: "Seasonal fruit", unit: "pcs", quantity: 40, par: 15, cost: 5000 },
  { name: "Lemons", unit: "pcs", quantity: 60, par: 20, cost: 1000 },
  { name: "Ginger", unit: "g", quantity: 1000, par: 300, cost: 20 },
  { name: "Spices", unit: "g", quantity: 2000, par: 500, cost: 50 },
  { name: "Cooking oil", unit: "ml", quantity: 10000, par: 3000, cost: 3 },
  { name: "Salt", unit: "g", quantity: 5000, par: 1000, cost: 2 },
  { name: "Sugar", unit: "g", quantity: 5000, par: 1500, cost: 12 },
  { name: "Honey", unit: "ml", quantity: 2000, par: 500, cost: 100 },
  { name: "Eggs", unit: "pcs", quantity: 120, par: 40, cost: 2000 },
  { name: "Milk", unit: "ml", quantity: 20000, par: 5000, cost: 6 },
  { name: "Butter", unit: "g", quantity: 2000, par: 500, cost: 100 },
  { name: "Cheese", unit: "g", quantity: 2000, par: 500, cost: 120 },
  { name: "Tea leaves", unit: "g", quantity: 3000, par: 1000, cost: 40 },
  { name: "Coffee beans", unit: "g", quantity: 3000, par: 1000, cost: 150 },
  { name: "Porridge flour", unit: "g", quantity: 5000, par: 1500, cost: 15 },
  { name: "Juice", unit: "ml", quantity: 10000, par: 3000, cost: 5 },
  { name: "Soda", unit: "pcs", quantity: 48, par: 12, cost: 6000 },
  { name: "Bottled water", unit: "pcs", quantity: 60, par: 20, cost: 4000 },
  { name: "Ice cream", unit: "g", quantity: 3000, par: 1000, cost: 30 },
  { name: "Sausages", unit: "pcs", quantity: 100, par: 30, cost: 5000 },
  { name: "Smokies", unit: "pcs", quantity: 60, par: 20, cost: 3000 },
  { name: "Bacon", unit: "g", quantity: 2000, par: 500, cost: 100 },
  { name: "Kebab", unit: "pcs", quantity: 50, par: 20, cost: 10000 },
  { name: "Samosa", unit: "pcs", quantity: 100, par: 30, cost: 3000 },
  { name: "Spring rolls", unit: "pcs", quantity: 60, par: 20, cost: 3000 },
  { name: "Chicken nuggets", unit: "pcs", quantity: 80, par: 25, cost: 4000 },
  { name: "Chicken wings", unit: "pcs", quantity: 60, par: 20, cost: 5000 },
  { name: "Chicken drumsticks", unit: "pcs", quantity: 60, par: 20, cost: 4000 },
  { name: "Meat pie", unit: "pcs", quantity: 30, par: 10, cost: 12000 },
  { name: "Chicken pie", unit: "pcs", quantity: 30, par: 10, cost: 14000 },
  { name: "Nduma", unit: "pcs", quantity: 50, par: 20, cost: 3000 },
  { name: "Sweet potatoes", unit: "pcs", quantity: 50, par: 20, cost: 3000 },
] as const;



const RECIPES = [
  { item: "Wet Fried / Stewed Chicken", stock: "Chicken", quantity: 250 },
  { item: "Wet Fried / Stewed Chicken", stock: "Tomatoes", quantity: 50 },
  { item: "Wet Fried / Stewed Chicken", stock: "Onions", quantity: 30 },
  { item: "Wet Fried / Stewed Chicken", stock: "Cooking oil", quantity: 20 },
  { item: "Dry Fried / Pan Fried Chicken", stock: "Chicken", quantity: 250 },
  { item: "Dry Fried / Pan Fried Chicken", stock: "Onions", quantity: 30 },
  { item: "Dry Fried / Pan Fried Chicken", stock: "Cooking oil", quantity: 30 },
  { item: "Boiled Kuku", stock: "Chicken", quantity: 250 },
  { item: "Boiled Kuku", stock: "Onions", quantity: 20 },
  { item: "Full Kienyeji Chicken", stock: "Kienyeji chicken", quantity: 1 },
  { item: "Full Kienyeji Chicken", stock: "Cooking oil", quantity: 30 },
  { item: "Full Kienyeji Chicken", stock: "Onions", quantity: 50 },
  { item: "Wet / Stewed Broiler", stock: "Chicken", quantity: 250 },
  { item: "Wet / Stewed Broiler", stock: "Tomatoes", quantity: 50 },
  { item: "Wet / Stewed Broiler", stock: "Onions", quantity: 30 },
  { item: "Wet / Stewed Broiler", stock: "Cooking oil", quantity: 20 },
  { item: "Dry Fry Broiler", stock: "Chicken", quantity: 250 },
  { item: "Dry Fry Broiler", stock: "Onions", quantity: 30 },
  { item: "Dry Fry Broiler", stock: "Cooking oil", quantity: 30 },
  { item: "Wet Fried Fish", stock: "Fish", quantity: 1 },
  { item: "Wet Fried Fish", stock: "Tomatoes", quantity: 50 },
  { item: "Wet Fried Fish", stock: "Onions", quantity: 30 },
  { item: "Wet Fried Fish", stock: "Cooking oil", quantity: 30 },
  { item: "Dry Fry Fish", stock: "Fish", quantity: 1 },
  { item: "Dry Fry Fish", stock: "Cooking oil", quantity: 30 },
  { item: "Fish Fillet", stock: "Fish fillet", quantity: 250 },
  { item: "Fish Fillet", stock: "Cooking oil", quantity: 30 },
  { item: "Fish in Coconut Sauce", stock: "Fish", quantity: 1 },
  { item: "Fish in Coconut Sauce", stock: "Coconut milk", quantity: 150 },
  { item: "Fish in Coconut Sauce", stock: "Tomatoes", quantity: 50 },
  { item: "Fish in Coconut Sauce", stock: "Onions", quantity: 30 },
  { item: "Pork Chops", stock: "Pork chops", quantity: 300 },
  { item: "Pork Chops", stock: "Cooking oil", quantity: 20 },
  { item: "Pork Chops", stock: "Spices", quantity: 5 },
  { item: "Pan Fried Pork (¼)", stock: "Pork", quantity: 250 },
  { item: "Pan Fried Pork (¼)", stock: "Onions", quantity: 30 },
  { item: "Pan Fried Pork (¼)", stock: "Cooking oil", quantity: 20 },
  { item: "Pork Ribs", stock: "Pork ribs", quantity: 400 },
  { item: "Pork Ribs", stock: "Cooking oil", quantity: 20 },
  { item: "Pork Ribs", stock: "Spices", quantity: 5 },
  { item: "Marinated Pork (¼)", stock: "Pork", quantity: 250 },
  { item: "Marinated Pork (¼)", stock: "Honey", quantity: 10 },
  { item: "Marinated Pork (¼)", stock: "Spices", quantity: 5 },
  { item: "Marinated Pork (½)", stock: "Pork", quantity: 500 },
  { item: "Marinated Pork (½)", stock: "Honey", quantity: 20 },
  { item: "Marinated Pork (½)", stock: "Spices", quantity: 5 },
  { item: "Stewed Beef (¼)", stock: "Beef", quantity: 250 },
  { item: "Stewed Beef (¼)", stock: "Tomatoes", quantity: 50 },
  { item: "Stewed Beef (¼)", stock: "Onions", quantity: 30 },
  { item: "Boiled Beef (¼)", stock: "Beef", quantity: 250 },
  { item: "Boiled Beef (¼)", stock: "Onions", quantity: 20 },
  { item: "Fried Beef (¼)", stock: "Beef", quantity: 250 },
  { item: "Fried Beef (¼)", stock: "Onions", quantity: 30 },
  { item: "Fried Beef (¼)", stock: "Cooking oil", quantity: 20 },
  { item: "Beef Goulash", stock: "Beef", quantity: 300 },
  { item: "Beef Goulash", stock: "Tomatoes", quantity: 50 },
  { item: "Beef Goulash", stock: "Onions", quantity: 30 },
  { item: "Beef Goulash", stock: "Spices", quantity: 5 },
  { item: "Pan Fried Mbuzi (¼)", stock: "Goat meat", quantity: 250 },
  { item: "Pan Fried Mbuzi (¼)", stock: "Onions", quantity: 30 },
  { item: "Pan Fried Mbuzi (¼)", stock: "Cooking oil", quantity: 20 },
  { item: "Wet Fried Mbuzi (¼)", stock: "Goat meat", quantity: 250 },
  { item: "Wet Fried Mbuzi (¼)", stock: "Tomatoes", quantity: 50 },
  { item: "Wet Fried Mbuzi (¼)", stock: "Onions", quantity: 30 },
  { item: "Wet Fried Mbuzi (¼)", stock: "Cooking oil", quantity: 20 },
  { item: "Boiled Mbuzi (½)", stock: "Goat meat", quantity: 500 },
  { item: "Boiled Mbuzi (½)", stock: "Onions", quantity: 20 },
  { item: "Tumbukiza Mbuzi (½)", stock: "Goat meat", quantity: 500 },
  { item: "Tumbukiza Mbuzi (½)", stock: "Tomatoes", quantity: 50 },
  { item: "Tumbukiza Mbuzi (½)", stock: "Onions", quantity: 30 },
  { item: "Tumbukiza Mbuzi (½)", stock: "Spices", quantity: 5 },
  { item: "Mbuzi Choma (½)", stock: "Goat meat", quantity: 500 },
  { item: "Mbuzi Choma (½)", stock: "Spices", quantity: 5 },
  { item: "Kuku Choma (½)", stock: "Chicken", quantity: 500 },
  { item: "Kuku Choma (½)", stock: "Spices", quantity: 5 },
  { item: "Beef Choma (½)", stock: "Beef", quantity: 500 },
  { item: "Beef Choma (½)", stock: "Spices", quantity: 5 },
  { item: "White Ugali", stock: "White ugali flour", quantity: 200 },
  { item: "Brown Ugali", stock: "Brown ugali flour", quantity: 200 },
  { item: "Green Grams", stock: "Green grams", quantity: 150 },
  { item: "Green Grams", stock: "Onions", quantity: 20 },
  { item: "Green Grams", stock: "Cooking oil", quantity: 10 },
  { item: "Plain Rice", stock: "Rice", quantity: 200 },
  { item: "Vegetable Rice", stock: "Rice", quantity: 200 },
  { item: "Vegetable Rice", stock: "Mixed vegetables", quantity: 100 },
  { item: "Vegetable Rice", stock: "Cooking oil", quantity: 10 },
  { item: "Beef Pilau", stock: "Rice", quantity: 200 },
  { item: "Beef Pilau", stock: "Beef", quantity: 100 },
  { item: "Beef Pilau", stock: "Onions", quantity: 30 },
  { item: "Beef Pilau", stock: "Spices", quantity: 5 },
  { item: "Plain Pilau", stock: "Rice", quantity: 200 },
  { item: "Plain Pilau", stock: "Onions", quantity: 30 },
  { item: "Plain Pilau", stock: "Spices", quantity: 5 },
  { item: "Plain Biryani", stock: "Rice", quantity: 200 },
  { item: "Plain Biryani", stock: "Onions", quantity: 30 },
  { item: "Plain Biryani", stock: "Spices", quantity: 5 },
  { item: "Chicken Biryani", stock: "Rice", quantity: 200 },
  { item: "Chicken Biryani", stock: "Chicken", quantity: 200 },
  { item: "Chicken Biryani", stock: "Onions", quantity: 30 },
  { item: "Chicken Biryani", stock: "Spices", quantity: 5 },
  { item: "Potato Wedges", stock: "Potatoes", quantity: 250 },
  { item: "Potato Wedges", stock: "Cooking oil", quantity: 30 },
  { item: "Bhajia", stock: "Potatoes", quantity: 250 },
  { item: "Bhajia", stock: "Wheat flour", quantity: 50 },
  { item: "Bhajia", stock: "Cooking oil", quantity: 50 },
  { item: "Roasted Potato", stock: "Potatoes", quantity: 250 },
  { item: "Roasted Potato", stock: "Cooking oil", quantity: 20 },
  { item: "Matoke", stock: "Matoke", quantity: 250 },
  { item: "Matoke", stock: "Onions", quantity: 20 },
  { item: "Matoke", stock: "Cooking oil", quantity: 10 },
  { item: "Yellow Beans", stock: "Yellow beans", quantity: 150 },
  { item: "Yellow Beans", stock: "Onions", quantity: 20 },
  { item: "Yellow Beans", stock: "Cooking oil", quantity: 10 },
  { item: "Githeri", stock: "Maize", quantity: 150 },
  { item: "Githeri", stock: "Beans", quantity: 100 },
  { item: "Githeri", stock: "Onions", quantity: 20 },
  { item: "Githeri", stock: "Cooking oil", quantity: 10 },
  { item: "Egg Curry", stock: "Eggs", quantity: 2 },
  { item: "Egg Curry", stock: "Tomatoes", quantity: 50 },
  { item: "Egg Curry", stock: "Onions", quantity: 30 },
  { item: "Egg Curry", stock: "Cooking oil", quantity: 10 },
  { item: "Chicken Nuggets", stock: "Chicken nuggets", quantity: 5 },
  { item: "Chicken Nuggets", stock: "Cooking oil", quantity: 30 },
  { item: "Drumsticks", stock: "Chicken drumsticks", quantity: 3 },
  { item: "Drumsticks", stock: "Cooking oil", quantity: 30 },
  { item: "Chicken Wings", stock: "Chicken wings", quantity: 6 },
  { item: "Chicken Wings", stock: "Cooking oil", quantity: 30 },
  { item: "Sliced Pizza", stock: "Pizza base", quantity: 1 },
  { item: "Sliced Pizza", stock: "Cheese", quantity: 20 },
  { item: "Sliced Pizza", stock: "Pizza sauce", quantity: 20 },
  { item: "Chicken Pizza (Medium)", stock: "Pizza base", quantity: 1 },
  { item: "Chicken Pizza (Medium)", stock: "Chicken", quantity: 150 },
  { item: "Chicken Pizza (Medium)", stock: "Cheese", quantity: 80 },
  { item: "Chicken Pizza (Medium)", stock: "Pizza sauce", quantity: 50 },
  { item: "Chicken Pizza (Large)", stock: "Pizza base", quantity: 1 },
  { item: "Chicken Pizza (Large)", stock: "Chicken", quantity: 250 },
  { item: "Chicken Pizza (Large)", stock: "Cheese", quantity: 120 },
  { item: "Chicken Pizza (Large)", stock: "Pizza sauce", quantity: 80 },
  { item: "Beef Pizza (Medium)", stock: "Pizza base", quantity: 1 },
  { item: "Beef Pizza (Medium)", stock: "Beef", quantity: 150 },
  { item: "Beef Pizza (Medium)", stock: "Cheese", quantity: 80 },
  { item: "Beef Pizza (Medium)", stock: "Pizza sauce", quantity: 50 },
  { item: "Beef Pizza (Large)", stock: "Pizza base", quantity: 1 },
  { item: "Beef Pizza (Large)", stock: "Beef", quantity: 250 },
  { item: "Beef Pizza (Large)", stock: "Cheese", quantity: 120 },
  { item: "Beef Pizza (Large)", stock: "Pizza sauce", quantity: 80 },
  { item: "Hawaii Pizza (Medium)", stock: "Pizza base", quantity: 1 },
  { item: "Hawaii Pizza (Medium)", stock: "Pork", quantity: 100 },
  { item: "Hawaii Pizza (Medium)", stock: "Pineapple", quantity: 100 },
  { item: "Hawaii Pizza (Medium)", stock: "Cheese", quantity: 80 },
  { item: "Hawaii Pizza (Medium)", stock: "Pizza sauce", quantity: 50 },
  { item: "Hawaii Pizza (Large)", stock: "Pizza base", quantity: 1 },
  { item: "Hawaii Pizza (Large)", stock: "Pork", quantity: 150 },
  { item: "Hawaii Pizza (Large)", stock: "Pineapple", quantity: 150 },
  { item: "Hawaii Pizza (Large)", stock: "Cheese", quantity: 120 },
  { item: "Hawaii Pizza (Large)", stock: "Pizza sauce", quantity: 80 },
  {
    item: "Vegetarian / Peri-peri Pizza (Medium)",
    stock: "Pizza base",
    quantity: 1,
  },
  {
    item: "Vegetarian / Peri-peri Pizza (Medium)",
    stock: "Mixed vegetables",
    quantity: 150,
  },
  {
    item: "Vegetarian / Peri-peri Pizza (Medium)",
    stock: "Cheese",
    quantity: 80,
  },
  {
    item: "Vegetarian / Peri-peri Pizza (Medium)",
    stock: "Pizza sauce",
    quantity: 50,
  },
  {
    item: "Vegetarian / Peri-peri Pizza (Medium)",
    stock: "Spices",
    quantity: 5,
  },
  {
    item: "Vegetarian / Peri-peri Pizza (Large)",
    stock: "Pizza base",
    quantity: 1,
  },
  {
    item: "Vegetarian / Peri-peri Pizza (Large)",
    stock: "Mixed vegetables",
    quantity: 250,
  },
  {
    item: "Vegetarian / Peri-peri Pizza (Large)",
    stock: "Cheese",
    quantity: 120,
  },
  {
    item: "Vegetarian / Peri-peri Pizza (Large)",
    stock: "Pizza sauce",
    quantity: 80,
  },
  {
    item: "Vegetarian / Peri-peri Pizza (Large)",
    stock: "Spices",
    quantity: 5,
  },
  { item: "Managu", stock: "Managu", quantity: 200 },
  { item: "Managu", stock: "Onions", quantity: 20 },
  { item: "Managu", stock: "Cooking oil", quantity: 10 },
  { item: "Kales", stock: "Kales", quantity: 200 },
  { item: "Kales", stock: "Onions", quantity: 20 },
  { item: "Kales", stock: "Cooking oil", quantity: 10 },
  { item: "Cabbage", stock: "Cabbage", quantity: 200 },
  { item: "Cabbage", stock: "Onions", quantity: 20 },
  { item: "Cabbage", stock: "Cooking oil", quantity: 10 },
  { item: "Kienyeji Greens", stock: "Kienyeji greens", quantity: 200 },
  { item: "Kienyeji Greens", stock: "Onions", quantity: 20 },
  { item: "Kienyeji Greens", stock: "Cooking oil", quantity: 10 },
  { item: "Fried / Stewed Matumbo", stock: "Matumbo", quantity: 200 },
  { item: "Fried / Stewed Matumbo", stock: "Tomatoes", quantity: 50 },
  { item: "Fried / Stewed Matumbo", stock: "Onions", quantity: 30 },
  { item: "Fried / Stewed Matumbo", stock: "Cooking oil", quantity: 20 },
  { item: "Dry Fry Matumbo", stock: "Matumbo", quantity: 200 },
  { item: "Dry Fry Matumbo", stock: "Onions", quantity: 30 },
  { item: "Dry Fry Matumbo", stock: "Cooking oil", quantity: 20 },
  { item: "Full Breakfast", stock: "Eggs", quantity: 2 },
  { item: "Full Breakfast", stock: "Sausages", quantity: 1 },
  { item: "Full Breakfast", stock: "Bread slices", quantity: 2 },
  { item: "Full Breakfast", stock: "Tea leaves", quantity: 5 },
  { item: "Full Breakfast", stock: "Milk", quantity: 200 },
  { item: "Full Breakfast", stock: "Juice", quantity: 250 },
  { item: "Full Breakfast", stock: "Nduma", quantity: 1 },
  { item: "Full Breakfast", stock: "Sweet potatoes", quantity: 2 },
  { item: "Full Breakfast", stock: "Seasonal fruit", quantity: 1 },
  { item: "Half Breakfast", stock: "Sausages", quantity: 1 },
  { item: "Half Breakfast", stock: "Eggs", quantity: 1 },
  { item: "Half Breakfast", stock: "Juice", quantity: 150 },
  { item: "Half Breakfast", stock: "Tea leaves", quantity: 5 },
  { item: "Half Breakfast", stock: "Milk", quantity: 200 },
  { item: "Half Breakfast", stock: "Seasonal fruit", quantity: 1 },
  { item: "Breakfast Combo", stock: "Mandazi", quantity: 2 },
  { item: "Breakfast Combo", stock: "Sausages", quantity: 1 },
  { item: "Breakfast Combo", stock: "Eggs", quantity: 2 },
  { item: "Breakfast Combo", stock: "Cooking oil", quantity: 20 },
  { item: "African Tea", stock: "Tea leaves", quantity: 5 },
  { item: "African Tea", stock: "Milk", quantity: 200 },
  { item: "Porridge", stock: "Porridge flour", quantity: 100 },
  { item: "Porridge", stock: "Milk", quantity: 100 },
  { item: "Black Tea", stock: "Tea leaves", quantity: 5 },
  { item: "Ginger Tea", stock: "Tea leaves", quantity: 5 },
  { item: "Ginger Tea", stock: "Ginger", quantity: 10 },
  { item: "Ginger Tea", stock: "Milk", quantity: 100 },
  { item: "Masala Tea", stock: "Tea leaves", quantity: 5 },
  { item: "Masala Tea", stock: "Milk", quantity: 200 },
  { item: "Masala Tea", stock: "Spices", quantity: 5 },
  { item: "Dawa", stock: "Honey", quantity: 20 },
  { item: "Dawa", stock: "Lemons", quantity: 1 },
  { item: "Dawa", stock: "Ginger", quantity: 10 },
  { item: "Cappuccino / Latte / Americano", stock: "Coffee beans", quantity: 10 },
  { item: "Cappuccino / Latte / Americano", stock: "Milk", quantity: 200 },
  { item: "Soda", stock: "Soda", quantity: 1 },
  { item: "Fresh Juice", stock: "Juice", quantity: 300 },
  { item: "Dasani Water (300 ml)", stock: "Bottled water", quantity: 1 },
  { item: "Dasani Water (1 Litre)", stock: "Bottled water", quantity: 1 },
  { item: "Milkshake", stock: "Milk", quantity: 200 },
  { item: "Milkshake", stock: "Ice cream", quantity: 100 },
  { item: "Milkshake", stock: "Sugar", quantity: 10 },
  { item: "Ice Cream", stock: "Ice cream", quantity: 200 },
  { item: "Cold Fresh Milk", stock: "Milk", quantity: 250 },
  { item: "Samosa", stock: "Samosa", quantity: 1 },
  { item: "Samosa", stock: "Cooking oil", quantity: 20 },
  { item: "Sausages", stock: "Sausages", quantity: 2 },
  { item: "Smokies", stock: "Smokies", quantity: 1 },
  { item: "Kebab", stock: "Kebab", quantity: 1 },
  { item: "Bacon", stock: "Bacon", quantity: 100 },
  { item: "Chapati (2)", stock: "Chapati", quantity: 2 },
  { item: "Mandazi (2)", stock: "Mandazi", quantity: 2 },
  { item: "Nduma (2)", stock: "Nduma", quantity: 2 },
  { item: "Spring Rolls", stock: "Spring rolls", quantity: 2 },
  { item: "Spring Rolls", stock: "Cooking oil", quantity: 20 },
  { item: "Meat Pie", stock: "Meat pie", quantity: 1 },
  { item: "Chicken Pie", stock: "Chicken pie", quantity: 1 },
  { item: "Plain Chips", stock: "Potatoes", quantity: 250 },
  { item: "Plain Chips", stock: "Cooking oil", quantity: 50 },
  { item: "Vegetable Salad", stock: "Mixed vegetables", quantity: 200 },
  { item: "Vegetable Salad", stock: "Cucumber", quantity: 50 },
  { item: "Vegetable Salad", stock: "Tomatoes", quantity: 50 },
  { item: "Vegetable Salad", stock: "Onions", quantity: 20 },
  { item: "Fruit Salad", stock: "Seasonal fruit", quantity: 2 },
  { item: "Kachumbari", stock: "Tomatoes", quantity: 100 },
  { item: "Kachumbari", stock: "Onions", quantity: 50 },
  { item: "Kachumbari", stock: "Cucumber", quantity: 30 },
  { item: "Kachumbari", stock: "Lemons", quantity: 1 },
  {
    item: "Garnished Fries (with Sliced Sausage)",
    stock: "Potatoes",
    quantity: 200,
  },
  {
    item: "Garnished Fries (with Sliced Sausage)",
    stock: "Cooking oil",
    quantity: 30,
  },
  {
    item: "Garnished Fries (with Sliced Sausage)",
    stock: "Sausages",
    quantity: 1,
  },
  { item: "Platter for Two", stock: "Beef", quantity: 350 },
  { item: "Platter for Two", stock: "Chapati", quantity: 2 },
  { item: "Platter for Two", stock: "Potatoes", quantity: 200 },
  { item: "Platter for Two", stock: "White ugali flour", quantity: 150 },
  { item: "Platter for Two", stock: "Mixed vegetables", quantity: 100 },
  { item: "Platter for Five", stock: "Beef", quantity: 500 },
  { item: "Platter for Five", stock: "Chicken", quantity: 500 },
  { item: "Platter for Five", stock: "Potatoes", quantity: 300 },
  { item: "Platter for Five", stock: "Chapati", quantity: 4 },
  { item: "Platter for Five", stock: "White ugali flour", quantity: 300 },
  { item: "Platter for Five", stock: "Mixed vegetables", quantity: 200 },
  { item: "Platter for Five", stock: "Rice", quantity: 200 },
  { item: "Platter for Five", stock: "Tomatoes", quantity: 100 },
  { item: "Platter for Five", stock: "Onions", quantity: 50 },
  { item: "Plain Omelette", stock: "Eggs", quantity: 2 },
  { item: "Plain Omelette", stock: "Cooking oil", quantity: 20 },
  { item: "Spanish Omelette", stock: "Eggs", quantity: 2 },
  { item: "Spanish Omelette", stock: "Tomatoes", quantity: 50 },
  { item: "Spanish Omelette", stock: "Onions", quantity: 30 },
  { item: "Spanish Omelette", stock: "Cooking oil", quantity: 20 },
  { item: "Sun Side Up (1 Egg)", stock: "Eggs", quantity: 1 },
  { item: "Sun Side Up (1 Egg)", stock: "Cooking oil", quantity: 10 },
  { item: "Fried Eggs", stock: "Eggs", quantity: 2 },
  { item: "Fried Eggs", stock: "Cooking oil", quantity: 20 },
  { item: "Scrambled Eggs", stock: "Eggs", quantity: 2 },
  { item: "Scrambled Eggs", stock: "Milk", quantity: 30 },
  { item: "Scrambled Eggs", stock: "Cooking oil", quantity: 20 },
  { item: "Poached Eggs", stock: "Eggs", quantity: 2 },
  { item: "Boiled Eggs", stock: "Eggs", quantity: 2 },
] as const;



const ROOM_TYPES = [
  {
    name: "Deluxe",
    description: "Wi-Fi, bathroom",
    rate: 250000,
    capacity: 2,
    beds: "1 double bed",
    kitchen: 0,
    bathroom: 1,
    wifi: 1,
    tv: 0,
  },
  {
    name: "Standard",
    description: "Wi-Fi, bathroom",
    rate: 300000,
    capacity: 2,
    beds: "1 double bed",
    kitchen: 0,
    bathroom: 1,
    wifi: 1,
    tv: 0,
  },
  {
    name: "Exec Type1",
    description: "Fridge, cooker, kitchenette, Wi-Fi, bathroom",
    rate: 400000,
    capacity: 2,
    beds: "1 double bed",
    kitchen: 1,
    bathroom: 1,
    wifi: 1,
    tv: 0,
  },
  {
    name: "Exec Type2",
    description: "Fridge, cooker, kitchenette, Wi-Fi, bathroom",
    rate: 500000,
    capacity: 2,
    beds: "1 double bed",
    kitchen: 1,
    bathroom: 1,
    wifi: 1,
    tv: 0,
  },
  {
    name: "Suites",
    description: "Fridge, cooker, kitchenette, Wi-Fi, bathroom",
    rate: 1000000,
    capacity: 4,
    beds: "1 king + sofa bed",
    kitchen: 1,
    bathroom: 1,
    wifi: 1,
    tv: 0,
  },
] as const;

const ROOMS = [
  { number: "11", type: "Standard", floor: "1", status: "available", notes: null },
  { number: "12", type: "Standard", floor: "1", status: "available", notes: null },
  { number: "13", type: "Deluxe", floor: "1", status: "occupied", notes: null },
  { number: "14", type: "Exec Type2", floor: "1", status: "available", notes: null },
  {
    number: "15",
    type: "Standard",
    floor: "1",
    status: "cleaning",
    notes: "Guest checked out; deep clean in progress",
  },
  { number: "16", type: "Standard", floor: "1", status: "available", notes: null },
  { number: "17", type: "Standard", floor: "1", status: "available", notes: null },
  { number: "18", type: "Exec Type1", floor: "1", status: "available", notes: null },
  { number: "19", type: "Exec Type2", floor: "1", status: "available", notes: null },
  { number: "21", type: "Standard", floor: "2", status: "available", notes: null },
  { number: "22", type: "Standard", floor: "2", status: "available", notes: null },
  { number: "23", type: "Deluxe", floor: "2", status: "available", notes: null },
  { number: "24", type: "Exec Type2", floor: "2", status: "available", notes: null },
  { number: "25", type: "Standard", floor: "2", status: "available", notes: null },
  { number: "26", type: "Standard", floor: "2", status: "available", notes: null },
  { number: "27", type: "Standard", floor: "2", status: "available", notes: null },
  { number: "28", type: "Exec Type1", floor: "2", status: "available", notes: null },
  {
    number: "29",
    type: "Exec Type2",
    floor: "2",
    status: "maintenance",
    notes: "Air conditioner service",
  },
  {
    number: "Suite",
    type: "Suites",
    floor: "3",
    status: "occupied",
    notes: "Room-service demo suite",
  },
] as const;

function dateOffset(days: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

async function ensureStaff(
  db: Kysely<Database>,
  tenantId: string,
  now: string,
): Promise<void> {
  for (const member of STAFF) {
    const existing = await db
      .selectFrom("users")
      .select("id")
      .where("tenant_id", "=", tenantId)
      .where("name", "=", member.name)
      .executeTakeFirst();
    const userId = existing?.id ?? ulid();
    if (!existing) {
      await db
        .insertInto("users")
        .values({
          id: userId,
          tenant_id: tenantId,
          name: member.name,
          pin_hash: hashPin(SAMPLE_PIN),
          is_active: 1,
          must_change_pin: 0,
          created_at: now,
        })
        .execute();
    }
    const membership = await db
      .selectFrom("memberships")
      .select("id")
      .where("tenant_id", "=", tenantId)
      .where("user_id", "=", userId)
      .executeTakeFirst();
    if (!membership) {
      await db
        .insertInto("memberships")
        .values({
          id: ulid(),
          tenant_id: tenantId,
          user_id: userId,
          role: member.role,
          created_at: now,
        })
        .execute();
    }
  }
}

async function ensureMenu(
  db: Kysely<Database>,
  tenantId: string,
  venueId: string,
  stationIds: Record<string, string>,
  now: string,
): Promise<void> {
  for (const category of MENU) {
    const existing = await db
      .selectFrom("menu_categories")
      .select("id")
      .where("tenant_id", "=", tenantId)
      .where("name", "=", category.category)
      .executeTakeFirst();
    const categoryId = existing?.id ?? ulid();
    if (!existing) {
      await db
        .insertInto("menu_categories")
        .values({
          id: categoryId,
          tenant_id: tenantId,
          name: category.category,
          sort_order: category.sort,
          created_at: now,
        })
        .execute();
    }
    for (const [index, item] of category.items.entries()) {
      const found = await db
        .selectFrom("menu_items")
        .select("id")
        .where("tenant_id", "=", tenantId)
        .where("category_id", "=", categoryId)
        .where("name", "=", item.name)
        .executeTakeFirst();
      if (found) continue;
      await db
        .insertInto("menu_items")
        .values({
          id: ulid(),
          tenant_id: tenantId,
          category_id: categoryId,
          name: item.name,
          description: item.description,
          price_minor: item.price,
          tax_rate: 16,
          course: item.course,
          station_id: stationIds[item.station] ?? null,
          is_available: 1,
          sort_order: index + 1,
          created_at: now,
        })
        .execute();
    }
  }

  const groups = [
    {
      name: "Spice level",
      min: 1,
      max: 1,
      modifiers: [
        { name: "Mild", delta: 0 },
        { name: "Medium", delta: 0 },
        { name: "Hot", delta: 0 },
      ],
      items: ["Mbuzi Choma (½)", "Kuku Choma (½)", "Beef Choma (½)"],
    },
    {
      name: "Drink size",
      min: 1,
      max: 1,
      modifiers: [
        { name: "Regular", delta: 0 },
        { name: "Large", delta: 5000 },
      ],
      items: ["Fresh Juice", "Dawa"],
    },
  ];

  for (const group of groups) {
    const existing = await db
      .selectFrom("modifier_groups")
      .select("id")
      .where("tenant_id", "=", tenantId)
      .where("name", "=", group.name)
      .executeTakeFirst();
    const groupId = existing?.id ?? ulid();
    if (!existing) {
      await db
        .insertInto("modifier_groups")
        .values({
          id: groupId,
          tenant_id: tenantId,
          name: group.name,
          min_select: group.min,
          max_select: group.max,
          created_at: now,
        })
        .execute();
    }
    for (const [index, modifier] of group.modifiers.entries()) {
      const found = await db
        .selectFrom("modifiers")
        .select("id")
        .where("tenant_id", "=", tenantId)
        .where("group_id", "=", groupId)
        .where("name", "=", modifier.name)
        .executeTakeFirst();
      if (!found) {
        await db
          .insertInto("modifiers")
          .values({
            id: ulid(),
            tenant_id: tenantId,
            group_id: groupId,
            name: modifier.name,
            price_delta_minor: modifier.delta,
            sort_order: index + 1,
            created_at: now,
          })
          .execute();
      }
    }
    for (const itemName of group.items) {
      const item = await db
        .selectFrom("menu_items")
        .select("id")
        .where("tenant_id", "=", tenantId)
        .where("name", "=", itemName)
        .executeTakeFirst();
      if (!item) continue;
      const link = await db
        .selectFrom("menu_item_modifier_groups")
        .select("id")
        .where("tenant_id", "=", tenantId)
        .where("item_id", "=", item.id)
        .where("group_id", "=", groupId)
        .executeTakeFirst();
      if (!link) {
        await db
          .insertInto("menu_item_modifier_groups")
          .values({
            id: ulid(),
            tenant_id: tenantId,
            item_id: item.id,
            group_id: groupId,
            created_at: now,
          })
          .execute();
      }
    }
  }

  const areaIds = new Map<string, string>();
  for (const area of AREAS) {
    const existing = await db
      .selectFrom("areas")
      .select("id")
      .where("tenant_id", "=", tenantId)
      .where("venue_id", "=", venueId)
      .where("name", "=", area.name)
      .executeTakeFirst();
    const areaId = existing?.id ?? ulid();
    areaIds.set(area.name, areaId);
    if (!existing) {
      await db
        .insertInto("areas")
        .values({
          id: areaId,
          tenant_id: tenantId,
          venue_id: venueId,
          name: area.name,
          sort_order: area.sort,
          created_at: now,
        })
        .execute();
    }
  }
  for (const table of TABLES) {
    const areaId = areaIds.get(table.area);
    if (!areaId) continue;
    const existing = await db
      .selectFrom("dining_tables")
      .select("id")
      .where("tenant_id", "=", tenantId)
      .where("venue_id", "=", venueId)
      .where("area_id", "=", areaId)
      .where("name", "=", table.name)
      .executeTakeFirst();
    if (existing) continue;
    await db
      .insertInto("dining_tables")
      .values({
        id: ulid(),
        tenant_id: tenantId,
        venue_id: venueId,
        area_id: areaId,
        name: table.name,
        seats: table.seats,
        status: "available",
        created_at: now,
      })
      .execute();
  }
}

async function ensureStock(
  db: Kysely<Database>,
  tenantId: string,
  venueId: string,
  now: string,
): Promise<void> {
  const stockIds = new Map<string, string>();
  for (const stock of STOCK) {
    const existing = await db
      .selectFrom("stock_items")
      .select("id")
      .where("tenant_id", "=", tenantId)
      .where("venue_id", "=", venueId)
      .where("name", "=", stock.name)
      .executeTakeFirst();
    const stockId = existing?.id ?? ulid();
    stockIds.set(stock.name, stockId);
    if (!existing) {
      await db
        .insertInto("stock_items")
        .values({
          id: stockId,
          tenant_id: tenantId,
          venue_id: venueId,
          name: stock.name,
          unit: stock.unit,
          quantity: stock.quantity,
          par_level: stock.par,
          cost_minor: stock.cost,
          created_at: now,
          updated_at: now,
        })
        .execute();
    }
  }

  for (const supplier of [
    {
      name: "Nairobi Fresh Produce",
      phone: "+254700100200",
      email: "orders@nairobifresh.example",
    },
    {
      name: "Coastal Fish Supply",
      phone: "+254700300400",
      email: "sales@coastalfish.example",
    },
    {
      name: "Beverage Distributors",
      phone: "+254700500600",
      email: "orders@beverages.example",
    },
  ]) {
    const existing = await db
      .selectFrom("suppliers")
      .select("id")
      .where("tenant_id", "=", tenantId)
      .where("venue_id", "=", venueId)
      .where("name", "=", supplier.name)
      .executeTakeFirst();
    if (existing) continue;
    await db
      .insertInto("suppliers")
      .values({
        id: ulid(),
        tenant_id: tenantId,
        venue_id: venueId,
        name: supplier.name,
        phone: supplier.phone,
        email: supplier.email,
        created_at: now,
      })
      .execute();
  }

  for (const recipe of RECIPES) {
    const item = await db
      .selectFrom("menu_items")
      .select("id")
      .where("tenant_id", "=", tenantId)
      .where("name", "=", recipe.item)
      .executeTakeFirst();
    const stockId = stockIds.get(recipe.stock);
    if (!item || !stockId) continue;
    const existing = await db
      .selectFrom("recipes")
      .select("id")
      .where("tenant_id", "=", tenantId)
      .where("menu_item_id", "=", item.id)
      .where("stock_item_id", "=", stockId)
      .executeTakeFirst();
    if (existing) continue;
    await db
      .insertInto("recipes")
      .values({
        id: ulid(),
        tenant_id: tenantId,
        menu_item_id: item.id,
        stock_item_id: stockId,
        quantity: recipe.quantity,
        created_at: now,
      })
      .execute();
  }
}

async function ensureRooms(
  db: Kysely<Database>,
  tenantId: string,
  venueId: string,
  stationIds: Record<string, string>,
  now: string,
): Promise<void> {
  const typeIds = new Map<string, string>();
  for (const roomType of ROOM_TYPES) {
    const existing = await db
      .selectFrom("room_types")
      .select("id")
      .where("tenant_id", "=", tenantId)
      .where("venue_id", "=", venueId)
      .where("name", "=", roomType.name)
      .executeTakeFirst();
    const typeId = existing?.id ?? ulid();
    typeIds.set(roomType.name, typeId);
    const values = {
      description: roomType.description,
      base_rate_minor: roomType.rate,
      capacity: roomType.capacity,
      beds: roomType.beds,
      has_kitchen: roomType.kitchen,
      has_bathroom: roomType.bathroom,
      has_wifi: roomType.wifi,
      has_tv: roomType.tv,
    };
    if (existing) {
      await db
        .updateTable("room_types")
        .set(values)
        .where("id", "=", typeId)
        .where("tenant_id", "=", tenantId)
        .execute();
    } else {
      await db
        .insertInto("room_types")
        .values({
          id: typeId,
          tenant_id: tenantId,
          venue_id: venueId,
          name: roomType.name,
          ...values,
          created_at: now,
        })
        .execute();
    }
  }

  const roomIds = new Map<string, string>();
  for (const room of ROOMS) {
    const typeId = typeIds.get(room.type);
    if (!typeId) continue;
    const existing = await db
      .selectFrom("rooms")
      .select("id")
      .where("tenant_id", "=", tenantId)
      .where("venue_id", "=", venueId)
      .where("number", "=", room.number)
      .executeTakeFirst();
    const roomId = existing?.id ?? ulid();
    roomIds.set(room.number, roomId);
    if (existing) {
      await db
        .updateTable("rooms")
        .set({
          room_type_id: typeId,
          floor: room.floor,
          notes: room.notes,
          updated_at: now,
        })
        .where("id", "=", roomId)
        .where("tenant_id", "=", tenantId)
        .execute();
    } else {
      await db
        .insertInto("rooms")
        .values({
          id: roomId,
          tenant_id: tenantId,
          venue_id: venueId,
          room_type_id: typeId,
          number: room.number,
          floor: room.floor,
          status: room.status,
          notes: room.notes,
          created_at: now,
          updated_at: now,
        })
        .execute();
    }
  }

  const room13 = roomIds.get("13");
  const room15 = roomIds.get("15");
  const room16 = roomIds.get("16");
  const room17 = roomIds.get("17");
  const room18 = roomIds.get("18");
  const room28 = roomIds.get("28");
  const room29 = roomIds.get("29");
  const roomSuite = roomIds.get("Suite");
  if (
    !room13 ||
    !room15 ||
    !room16 ||
    !room17 ||
    !room18 ||
    !room28 ||
    !room29 ||
    !roomSuite
  )
    return;

  const daysAgo = (days: number): string =>
    new Date(Date.now() - days * 86_400_000).toISOString();
  const minutesAgo = (minutes: number): string =>
    new Date(Date.now() - minutes * 60_000).toISOString();

  type SampleBookingStatus =
    | "booked"
    | "checked_in"
    | "checked_out"
    | "cancelled";
  type SampleBooking = {
    roomId: string;
    guestName: string;
    guestPhone: string;
    guestEmail: string;
    adults: number;
    children: number;
    checkInDate: string;
    checkOutDate: string;
    status: SampleBookingStatus;
    rateMinor: number;
    depositMinor: number;
    notes: string;
    source: string;
    checkedInAt: string | null;
    checkedOutAt: string | null;
    createdAt?: string;
  };

  async function ensureBookingDeposit(
    bookingId: string,
    depositMinor: number,
  ): Promise<void> {
    if (depositMinor <= 0) return;
    const reference = `sample-deposit-${bookingId}`;
    const existing = await db
      .selectFrom("booking_payments")
      .select("id")
      .where("tenant_id", "=", tenantId)
      .where("booking_id", "=", bookingId)
      .where("reference", "=", reference)
      .executeTakeFirst();
    if (existing) {
      await db
        .updateTable("booking_payments")
        .set({ amount_minor: depositMinor })
        .where("id", "=", existing.id)
        .where("tenant_id", "=", tenantId)
        .execute();
      return;
    }
    await db
      .insertInto("booking_payments")
      .values({
        id: ulid(),
        tenant_id: tenantId,
        venue_id: venueId,
        booking_id: bookingId,
        kind: "deposit",
        method: "legacy",
        amount_minor: depositMinor,
        reference,
        proof: null,
        notes: "Sample booking deposit",
        idempotency_key: reference,
        created_by: null,
        created_at: now,
      })
      .execute();
  }

  async function ensureBooking(booking: SampleBooking): Promise<string> {
    const existing = await db
      .selectFrom("bookings")
      .select("id")
      .where("tenant_id", "=", tenantId)
      .where("venue_id", "=", venueId)
      .where("guest_name", "=", booking.guestName)
      .executeTakeFirst();
    if (existing) {
      await db
        .updateTable("bookings")
        .set({
          room_id: booking.roomId,
          guest_phone: booking.guestPhone,
          guest_email: booking.guestEmail,
          adults: booking.adults,
          children: booking.children,
          check_in_date: booking.checkInDate,
          check_out_date: booking.checkOutDate,
          status: booking.status,
          rate_minor: booking.rateMinor,
          deposit_minor: booking.depositMinor,
          notes: booking.notes,
          source: booking.source,
          checked_in_at: booking.checkedInAt,
          checked_out_at: booking.checkedOutAt,
          updated_at: now,
        })
        .where("id", "=", existing.id)
        .execute();
      await ensureBookingDeposit(existing.id, booking.depositMinor);
      return existing.id;
    }
    const id = ulid();
    await db
      .insertInto("bookings")
      .values({
        id,
        tenant_id: tenantId,
        venue_id: venueId,
        room_id: booking.roomId,
        guest_name: booking.guestName,
        guest_phone: booking.guestPhone,
        guest_email: booking.guestEmail,
        adults: booking.adults,
        children: booking.children,
        check_in_date: booking.checkInDate,
        check_out_date: booking.checkOutDate,
        status: booking.status,
        rate_minor: booking.rateMinor,
        deposit_minor: booking.depositMinor,
        deposit_method: booking.depositMinor > 0 ? "legacy" : null,
        deposit_reference:
          booking.depositMinor > 0 ? `sample-deposit-${id}` : null,
        cancellation_penalty_minor: 0,
        cancellation_reason: null,
        check_in_exception: null,
        check_out_exception: null,
        notes: booking.notes,
        source: booking.source,
        created_by: null,
        checked_in_at: booking.checkedInAt,
        checked_out_at: booking.checkedOutAt,
        created_at: booking.createdAt ?? now,
        updated_at: now,
      })
      .execute();
    await ensureBookingDeposit(id, booking.depositMinor);
    return id;
  }

  type SamplePayment = {
    bookingId: string;
    method: string;
    amountMinor: number;
    reference: string;
    notes: string;
    createdAt: string;
  };

  async function ensurePayment(payment: SamplePayment): Promise<void> {
    const existing = await db
      .selectFrom("booking_payments")
      .select("id")
      .where("tenant_id", "=", tenantId)
      .where("booking_id", "=", payment.bookingId)
      .where("reference", "=", payment.reference)
      .executeTakeFirst();
    if (existing) return;
    await db
      .insertInto("booking_payments")
      .values({
        id: ulid(),
        tenant_id: tenantId,
        venue_id: venueId,
        booking_id: payment.bookingId,
        kind: "payment",
        method: payment.method,
        amount_minor: payment.amountMinor,
        reference: payment.reference,
        proof: null,
        notes: payment.notes,
        idempotency_key: `sample-${payment.reference}`,
        created_by: null,
        created_at: payment.createdAt,
      })
      .execute();
  }

  const menuItems = await db
    .selectFrom("menu_items")
    .select([
      "id",
      "name",
      "price_minor",
      "tax_rate",
      "course",
      "station_id",
    ])
    .where("tenant_id", "=", tenantId)
    .execute();
  const menuByName = new Map(menuItems.map((item) => [item.name, item]));

  type SampleRoomOrder = {
    number: string;
    bookingId: string;
    status: string;
    deliveryStatus: string;
    items: { name: string; quantity: number }[];
    createdAt: string;
  };

  async function ensureRoomOrder(order: SampleRoomOrder): Promise<void> {
    const existing = await db
      .selectFrom("orders")
      .select("id")
      .where("tenant_id", "=", tenantId)
      .where("venue_id", "=", venueId)
      .where("number", "=", order.number)
      .executeTakeFirst();
    if (existing) return;
    const lines = order.items.flatMap((item) => {
      const menuItem = menuByName.get(item.name);
      if (!menuItem) return [];
      return [
        {
          menuItem,
          quantity: item.quantity,
          lineTotal: menuItem.price_minor * item.quantity,
        },
      ];
    });
    if (lines.length === 0) return;
    const total = lines.reduce((sum, line) => sum + line.lineTotal, 0);
    const tax = Math.round((total * 16) / 116);
    const id = ulid();
    await db
      .insertInto("orders")
      .values({
        id,
        tenant_id: tenantId,
        venue_id: venueId,
        table_id: null,
        number: order.number,
        status: order.status,
        subtotal_minor: total - tax,
        tax_minor: tax,
        total_minor: total,
        levy_minor: 0,
        levy_bps: 0,
        notes: "Sample room service order",
        discount_minor: 0,
        discount_reason: null,
        idempotency_key: `sample-room-order-${order.number}`,
        booking_id: order.bookingId,
        delivery_status: order.deliveryStatus,
        opened_by: null,
        created_at: order.createdAt,
        updated_at: order.createdAt,
        closed_at: order.status === "served" ? order.createdAt : null,
      })
      .execute();
    const itemStatus =
      order.status === "served"
        ? "served"
        : order.status === "ready"
          ? "ready"
          : "sent";
    await db
      .insertInto("order_items")
      .values(
        lines.map((line) => ({
          id: ulid(),
          tenant_id: tenantId,
          order_id: id,
          item_id: line.menuItem.id,
          name_snapshot: line.menuItem.name,
          unit_price_minor: line.menuItem.price_minor,
          quantity: line.quantity,
          tax_rate: line.menuItem.tax_rate,
          course: line.menuItem.course,
          station_id: line.menuItem.station_id,
          line_total_minor: line.lineTotal,
          notes: null,
          status: itemStatus,
          created_at: order.createdAt,
        })),
      )
      .execute();
  }

  const aminaId = await ensureBooking({
    roomId: room13,
    guestName: "Amina Yusuf",
    guestPhone: "+254711222333",
    guestEmail: "amina@example.com",
    adults: 2,
    children: 0,
    checkInDate: dateOffset(0),
    checkOutDate: dateOffset(2),
    status: "checked_in",
    rateMinor: 250000,
    depositMinor: 500000,
    notes: "In-house guest; room deposit paid, coffee charged to room.",
    source: "manual",
    checkedInAt: now,
    checkedOutAt: null,
  });
  await db
    .updateTable("rooms")
    .set({ status: "occupied", updated_at: now })
    .where("id", "=", room13)
    .execute();

  await ensureBooking({
    roomId: room18,
    guestName: "Brian Otieno",
    guestPhone: "+254722333444",
    guestEmail: "brian@example.com",
    adults: 1,
    children: 0,
    checkInDate: dateOffset(3),
    checkOutDate: dateOffset(5),
    status: "booked",
    rateMinor: 400000,
    depositMinor: 0,
    notes: "Future booking; awaiting deposit.",
    source: "phone",
    checkedInAt: null,
    checkedOutAt: null,
  });
  await db
    .updateTable("rooms")
    .set({ status: "available", updated_at: now })
    .where("id", "=", room18)
    .execute();

  const graceId = await ensureBooking({
    roomId: roomSuite,
    guestName: "Grace Wanjiku",
    guestPhone: "+254733444555",
    guestEmail: "grace@example.com",
    adults: 2,
    children: 1,
    checkInDate: dateOffset(0),
    checkOutDate: dateOffset(3),
    status: "checked_in",
    rateMinor: 1000000,
    depositMinor: 500000,
    notes: "Suite guest; room service charges and partial payment.",
    source: "website",
    checkedInAt: now,
    checkedOutAt: null,
  });
  await db
    .updateTable("rooms")
    .set({ status: "occupied", updated_at: now })
    .where("id", "=", roomSuite)
    .execute();

  await ensureBooking({
    roomId: room28,
    guestName: "Peter Mwangi",
    guestPhone: "+254744555666",
    guestEmail: "peter@example.com",
    adults: 2,
    children: 0,
    checkInDate: dateOffset(1),
    checkOutDate: dateOffset(4),
    status: "booked",
    rateMinor: 400000,
    depositMinor: 1000000,
    notes: "OTA booking; balance due at check-in.",
    source: "booking_com",
    checkedInAt: null,
    checkedOutAt: null,
  });
  await db
    .updateTable("rooms")
    .set({ status: "available", updated_at: now })
    .where("id", "=", room28)
    .execute();

  await ensureBooking({
    roomId: room15,
    guestName: "Lucy Achieng",
    guestPhone: "+254755666777",
    guestEmail: "lucy@example.com",
    adults: 2,
    children: 0,
    checkInDate: dateOffset(-2),
    checkOutDate: dateOffset(-1),
    status: "checked_out",
    rateMinor: 300000,
    depositMinor: 300000,
    notes: "Checked out; room awaiting housekeeping.",
    source: "phone",
    checkedInAt: daysAgo(2),
    checkedOutAt: daysAgo(1),
    createdAt: daysAgo(4),
  });
  await db
    .updateTable("rooms")
    .set({ status: "cleaning", updated_at: now })
    .where("id", "=", room15)
    .execute();

  const sarahId = await ensureBooking({
    roomId: room16,
    guestName: "Sarah Njeri",
    guestPhone: "+254766777888",
    guestEmail: "sarah@example.com",
    adults: 1,
    children: 0,
    checkInDate: dateOffset(-5),
    checkOutDate: dateOffset(-4),
    status: "checked_out",
    rateMinor: 300000,
    depositMinor: 0,
    notes: "Settled in cash at checkout.",
    source: "other",
    checkedInAt: daysAgo(5),
    checkedOutAt: daysAgo(4),
    createdAt: daysAgo(8),
  });

  await ensureBooking({
    roomId: room17,
    guestName: "John Kamau",
    guestPhone: "+254777888999",
    guestEmail: "john@example.com",
    adults: 2,
    children: 0,
    checkInDate: dateOffset(10),
    checkOutDate: dateOffset(12),
    status: "cancelled",
    rateMinor: 300000,
    depositMinor: 0,
    notes: "Cancelled by guest; no deposit taken.",
    source: "walk_in",
    checkedInAt: null,
    checkedOutAt: null,
    createdAt: daysAgo(1),
  });

  await ensurePayment({
    bookingId: graceId,
    method: "mpesa_manual",
    amountMinor: 1000000,
    reference: "SAMPLE-GRACE-MPESA",
    notes: "M-Pesa part-payment",
    createdAt: daysAgo(1),
  });
  await ensurePayment({
    bookingId: graceId,
    method: "cash",
    amountMinor: 250000,
    reference: "SAMPLE-GRACE-CASH",
    notes: "Cash part-payment",
    createdAt: minutesAgo(90),
  });
  await ensurePayment({
    bookingId: sarahId,
    method: "cash",
    amountMinor: 300000,
    reference: "SAMPLE-SARAH-CASH",
    notes: "Settled at checkout",
    createdAt: daysAgo(4),
  });

  await ensureRoomOrder({
    number: "#RS-1001",
    bookingId: aminaId,
    status: "served",
    deliveryStatus: "delivered",
    items: [{ name: "Cappuccino / Latte / Americano", quantity: 1 }],
    createdAt: minutesAgo(180),
  });
  await ensureRoomOrder({
    number: "#RS-1002",
    bookingId: aminaId,
    status: "sent",
    deliveryStatus: "pending",
    items: [{ name: "African Tea", quantity: 2 }],
    createdAt: minutesAgo(15),
  });
  await ensureRoomOrder({
    number: "#RS-1003",
    bookingId: graceId,
    status: "ready",
    deliveryStatus: "ready",
    items: [
      { name: "Beef Choma (½)", quantity: 1 },
      { name: "Fresh Juice", quantity: 1 },
    ],
    createdAt: minutesAgo(20),
  });
  await ensureRoomOrder({
    number: "#RS-1004",
    bookingId: graceId,
    status: "ready",
    deliveryStatus: "out_for_delivery",
    items: [{ name: "Nduma (2)", quantity: 1 }],
    createdAt: minutesAgo(35),
  });
  await ensureRoomOrder({
    number: "#RS-1005",
    bookingId: graceId,
    status: "preparing",
    deliveryStatus: "preparing",
    items: [{ name: "Chicken Pizza (Medium)", quantity: 1 }],
    createdAt: minutesAgo(8),
  });
  await db
    .updateTable("rooms")
    .set({ status: "maintenance", updated_at: now })
    .where("id", "=", room29)
    .execute();

  for (const number of [
    "101",
    "102",
    "103",
    "104",
    "201",
    "202",
    "301",
    "302",
    "303",
  ]) {
    const room = await db
      .selectFrom("rooms")
      .select("id")
      .where("tenant_id", "=", tenantId)
      .where("venue_id", "=", venueId)
      .where("number", "=", number)
      .executeTakeFirst();
    if (!room) continue;
    const booking = await db
      .selectFrom("bookings")
      .select("id")
      .where("tenant_id", "=", tenantId)
      .where("room_id", "=", room.id)
      .executeTakeFirst();
    if (booking) continue;
    await db
      .deleteFrom("rooms")
      .where("id", "=", room.id)
      .where("tenant_id", "=", tenantId)
      .execute();
  }

  const legacySuite = await db
    .selectFrom("room_types")
    .select("id")
    .where("tenant_id", "=", tenantId)
    .where("venue_id", "=", venueId)
    .where("name", "=", "Suite")
    .executeTakeFirst();
  if (legacySuite) {
    const inUse = await db
      .selectFrom("rooms")
      .select("id")
      .where("tenant_id", "=", tenantId)
      .where("room_type_id", "=", legacySuite.id)
      .executeTakeFirst();
    if (!inUse) {
      await db
        .deleteFrom("room_types")
        .where("id", "=", legacySuite.id)
        .where("tenant_id", "=", tenantId)
        .execute();
    }
  }
}

export async function seedSamples(db: Kysely<Database>): Promise<void> {
  const tenant = await db
    .selectFrom("tenants")
    .select("id")
    .orderBy("created_at")
    .executeTakeFirst();
  if (!tenant) return;
  const venue = await db
    .selectFrom("venues")
    .select("id")
    .where("tenant_id", "=", tenant.id)
    .orderBy("created_at")
    .executeTakeFirst();
  if (!venue) return;

  const now = new Date().toISOString();
  const stations = await db
    .selectFrom("stations")
    .select(["id", "type"])
    .where("tenant_id", "=", tenant.id)
    .where("venue_id", "=", venue.id)
    .execute();
  const stationIds: Record<string, string> = {};
  for (const station of stations) {
    stationIds[station.type] = station.id;
  }

  await ensureStaff(db, tenant.id, now);
  await ensureMenu(db, tenant.id, venue.id, stationIds, now);
  await ensureStock(db, tenant.id, venue.id, now);
  await ensureRooms(db, tenant.id, venue.id, stationIds, now);
}
