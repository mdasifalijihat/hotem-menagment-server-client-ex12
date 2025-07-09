const express = require("express");
const cors = require("cors");
const app = express();
require("dotenv").config();
const { MongoClient, ServerApiVersion } = require("mongodb");
const port = process.env.PORT || 3000;

// Middlewares
app.use(cors());
app.use(express.json());

const uri = `mongodb+srv://${process.env.DB_USER}:${process.env.DB_PASS}@cluster0.b5ecy6m.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0`;

// Create a MongoClient with a MongoClientOptions object to set the Stable API version
const client = new MongoClient(uri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  },
});

async function run() {
  try {
    // Connect the client to MongoDB
    await client.connect();

    const db = client.db("addMealsDB");
    const addMealsCollection = db.collection("addMeals");

    // ✅ GET: Fetch all meals
    app.get("/addMeals", async (req, res) => {
      try {
        const meals = await addMealsCollection.find().toArray();
        res.send(meals);
      } catch (err) {
        res.status(500).send({ message: "Failed to fetch meals", error: err });
      }
    });

    // get: fetch all meals
    app.get("/allMeals", async (req, res) => {
      const sortBy = req.query.sortBy;
      let sortOptions = {};

      if (sortBy === "likes") {
        sortOptions = { likes: -1 };
      } else if (sortBy === "reviews") {
        sortOptions = { reviews: -1 };
      }

      const meals = await addMealsCollection.find().sort(sortOptions).toArray();
      res.send(meals);
    });

    // ✅ POST: Add new meal
    app.post("/addMeals", async (req, res) => {
      const meal = {
        ...req.body,
        rating: 0,
        likes: 0,
        reviews_count: 0,
        price: parseFloat(req.body.price),
      };
      try {
        const result = await addMealsCollection.insertOne(meal);
        res.send(result);
      } catch (err) {
        res.status(500).send({ message: "Failed to add meal", error: err });
      }
    });

    // Confirm connection
    await client.db("admin").command({ ping: 1 });
    console.log("✅ Connected to MongoDB!");
  } catch (error) {
    console.error("❌ MongoDB connection failed:", error);
  }
}

run().catch(console.dir);

// Default route
app.get("/", (req, res) => {
  res.send("Hotel Management System is Running");
});

// Start server
app.listen(port, () => {
  console.log(`✅ Server is running on port ${port}`);
});
