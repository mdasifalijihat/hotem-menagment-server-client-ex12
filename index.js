const express = require("express");
const cors = require("cors");
const app = express();
require("dotenv").config();
const { MongoClient, ServerApiVersion, ObjectId } = require("mongodb");
const port = process.env.PORT || 3000;
// const stripe = require("stripe")(process.env.STRIPE_SECRET_KEY);
const stripe = require("stripe")(
  `sk_test_51Rjh7i04lLLa6OZyHaU3UhSzRJemrXXRyPhnuU9WTbcmyRZIcEwHmGF4fTkYC2D3zc8hMa1u3brrG5QuWqAzBRh500z1Iou3MX`
);
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");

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
    // await client.connect();

    const db = client.db("addMealsDB");
    const addMealsCollection = db.collection("addMeals");
    const usersCollection = db.collection("users");
    const paymentsCollection = db.collection("payments");
    const mealRequestsCollection = db.collection("mealRequests");
    const reviewsCollection = db.collection("reviews");
    const upcomingMealsCollection = db.collection("upcomingMeals");
    const adminCollection = db.collection("admins");
    const notificationsCollection = db.collection("notifications");

    // middleware to verify admin token
    const verifyAdmin = (req, res, next) => {
      const authHeader = req.headers.authorization;
      if (!authHeader) return res.status(403).send("Unauthorized");
      const token = authHeader.split(" ")[1];

      jwt.verify(token, process.env.JWT_SECRET, (err, decoded) => {
        if (err) return res.status(403).send("Invalid Token");
        req.admin = decoded;
        next();
      });
    };
    // Admin Login with Email & Password
    app.post("/admin-login", async (req, res) => {
      const { email, password } = req.body;

      if (email && password) {
        const token = jwt.sign({ email }, process.env.JWT_SECRET, {
          expiresIn: "1d",
        });
        return res.send({ token });
      }

      const isAdmin = await adminCollection.findOne({ email });

      if (!isAdmin) {
        return res.status(403).send("Unauthorized: Not an admin");
      }

      const token = jwt.sign({ email }, process.env.JWT_SECRET, {
        expiresIn: "1d",
      });
      res.send({ token });
    });

    app.patch("/make-admin", verifyAdmin, async (req, res) => {
      try {
        const { email } = req.body;
        if (!email) {
          return res.status(400).send({ message: "Email is required" });
        }

        // Delete all existing admins (remove all old admins)
        await adminCollection.deleteMany({});

        // Insert new admin
        const result = await adminCollection.insertOne({ email });

        res.send({ message: "Admin replaced successfully", result });
      } catch (error) {
        console.error("Error in /make-admin:", error);
        res.status(500).send({ message: "Internal Server Error" });
      }
    });

    ///change-password
    app.patch("/change-password", verifyAdmin, async (req, res) => {
      const { email, newPassword } = req.body;
      const hashed = await bcrypt.hash(newPassword, 10);
      const result = await usersCollection.updateOne(
        { email },
        { $set: { password: hashed } },
        { upsert: true }
      );
      res.send(result);
    });

    // 🔶 POST: Save user info from registration
    app.post("/users", async (req, res) => {
      const user = req.body;
      const result = await usersCollection.insertOne(user);
      res.send(result);
    });
    // Count all users
    app.get("/users/count", async (req, res) => {
      const count = await usersCollection.estimatedDocumentCount();
      res.json({ success: true, count });
    });

    // get api user
    app.get("/users/:email", async (req, res) => {
      const email = req.params.email;
      const query = { email };
      const user = await usersCollection.findOne(query);
      if (!user) {
        console.log("❌ Not found:", email); // add this
        return res.status(404).send({ message: "User not found" });
      }
      res.send(user);
    });

    // Update user info by email
    app.patch("/users/:email", async (req, res) => {
      const email = req.params.email;
      const updateData = req.body;
      try {
        const filter = { email };
        const updateDoc = { $set: updateData };
        const result = await usersCollection.updateOne(filter, updateDoc);

        if (result.matchedCount === 0) {
          return res.status(404).send({ message: "User not found" });
        }

        res.send({ message: "User updated successfully", result });
      } catch (error) {
        console.error("Update error:", error);
        res.status(500).send({ error: "Internal Server Error" });
      }
    });

    // GET: /subscribed-users?search=asif
    app.get("/subscribed-users", async (req, res) => {
      try {
        const search = req.query.search || "";
        // Step 1: Get all payments
        const payments = await paymentsCollection.find().toArray();
        const paidEmails = payments.map((p) => p.email);
        const emailToPackage = {};
        payments.forEach((p) => {
          emailToPackage[p.email] = p.package || "N/A";
        });
        // Step 2: Search paid users by name or email
        const query = {
          email: { $in: paidEmails },
          $or: [
            { name: { $regex: search, $options: "i" } },
            { email: { $regex: search, $options: "i" } },
          ],
        };
        const users = await usersCollection.find(query).toArray();
        // Step 3: Add package info to users
        const usersWithPackage = users.map((user) => ({
          ...user,
          package: emailToPackage[user.email] || "N/A",
        }));

        res.send(usersWithPackage);
      } catch (err) {
        res.status(500).send({ error: "Failed to load subscribed users" });
      }
    });

    // admin information Api
    // ✅ GET: Fetch all meals
    app.get("/addMeals", async (req, res) => {
      try {
        const meals = await addMealsCollection.find().toArray();
        res.send(meals);
      } catch (err) {
        res.status(500).send({ message: "Failed to fetch meals", error: err });
      }
    });

    // // get: fetch all meals
    app.get("/banners/meals", async (req, res) => {
      const { sortBy, search, category } = req.query;

      let sortOptions = {};
      if (sortBy === "likes") sortOptions = { likes: -1 };
      else if (sortBy === "reviews") sortOptions = { reviews_count: -1 };

      let filter = {};

      if (search) {
        filter.title = { $regex: search, $options: "i" };
      }

      if (category && category !== "all") {
        filter.category = category;
      }

      try {
        const meals = await addMealsCollection
          .find(filter)
          .sort(sortOptions)
          .toArray();

        res.send(meals);
      } catch (err) {
        res.status(500).send({ message: "Failed to fetch meals", error: err });
      }
    });

    // 2. Get top rated meals (sorted by rating, limit 6)
    app.get("/top-rated-meals", async (req, res) => {
      try {
        const meals = await addMealsCollection
          .find({})
          .sort({ rating: -1 })
          .limit(6)
          .toArray();
        res.send(meals);
      } catch (err) {
        res
          .status(500)
          .send({ message: "Failed to fetch top-rated meals", error: err });
      }
    });

    // 3. Get featured distributors (top 4 distributors by number of meals added)
    app.get("/featured-distributors", async (req, res) => {
      try {
        const distributors = await addMealsCollection
          .aggregate([
            { $group: { _id: "$distributor", count: { $sum: 1 } } },
            { $sort: { count: -1 } },
            { $limit: 4 },
            { $project: { _id: 0, distributor: "$_id", mealsCount: "$count" } },
          ])
          .toArray();

        res.send(distributors);
      } catch (err) {
        res
          .status(500)
          .send({ message: "Failed to fetch distributors", error: err });
      }
    });

    // GET /popular-meals - return top 10 meals sorted by likes descending
    app.get("/popular-meals", async (req, res) => {
      try {
        // Fetch top 10 meals sorted by likes descending
        const popularMeals = await addMealsCollection
          .find({})
          .sort({ likes: -1 })
          .limit(10)
          .toArray();

        res.send(popularMeals);
      } catch (error) {
        console.error("Failed to fetch popular meals:", error);
        res.status(500).send({ error: "Failed to fetch popular meals" });
      }
    });

    // ✅ POST: Add new meal
    app.post("/addMeals", async (req, res) => {
      const meal = {
        ...req.body,
        rating: 0,
        likes: 0,
        likedUsers: [],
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

    // DELETE /meals/:id
    app.delete("/meals/:id", async (req, res) => {
      try {
        const id = req.params.id;
        const result = await addMealsCollection.deleteOne({
          _id: new ObjectId(id),
        });

        if (result.deletedCount === 0) {
          return res.status(404).send({ message: "Meal not found" });
        }

        res.send({ message: "Meal deleted successfully" });
      } catch (error) {
        console.error("Delete meal error:", error);
        res.status(500).send({ message: "Internal Server Error", error });
      }
    });
    // Count all meals
    app.get("/meals/count", async (req, res) => {
      const count = await addMealsCollection.estimatedDocumentCount();
      res.send({ count });
    });

    // GET /meals/:id
    app.get("/meals/:id", async (req, res) => {
      const id = req.params.id;
      const meal = await addMealsCollection.findOne({ _id: new ObjectId(id) });
      res.send(meal);
    });

    // put api
    app.put("/meals/:id", async (req, res) => {
      const id = req.params.id;
      const updateData = req.body;

      // Optional: validate updateData here

      const result = await addMealsCollection.updateOne(
        { _id: new ObjectId(id) },
        {
          $set: {
            title: updateData.title,
            category: updateData.category,
            price: updateData.price,
            ingredients: updateData.ingredients,
            description: updateData.description,
            image: updateData.image,
            postTime: updateData.postTime,
            distributor: updateData.distributor,
            email: updateData.email,
            rating: updateData.rating,
            likes: updateData.likes,
            reviews: updateData.reviews,
            reviews_count: updateData.reviews_count,
          },
        }
      );

      res.send(result);
    });

    // PATCH /meals/:id/like
    app.patch("/meals/:id/like", async (req, res) => {
      const mealId = req.params.id;
      const { email } = req.body;

      try {
        const meal = await addMealsCollection.findOne({
          _id: new ObjectId(mealId),
        });

        if (!meal) {
          return res.status(404).send({ message: "Meal not found" });
        }
        const likedUsers = meal.likedUsers || [];

        if (likedUsers.includes(email)) {
          return res
            .status(409)
            .send({ message: "User has already liked this meal" });
        }

        const updateDoc = {
          $inc: { likes: 1 },
          $addToSet: { likedUsers: email },
        };

        await addMealsCollection.updateOne(
          { _id: new ObjectId(mealId) },
          updateDoc
        );

        res.send({ message: "Meal liked successfully" });
      } catch (error) {
        console.error("Like failed:", error);
        res.status(500).send({ message: "Internal Server Error" });
      }
    });

    // post meal
    app.post("/meal-requests", async (req, res) => {
      const request = req.body;

      try {
        const result = await mealRequestsCollection.insertOne({
          ...request,
          status: "pending",
          requestedAt: new Date(),
        });
        // 🔔 Notify user (request received)
        try {
          await createNotification({
            email: request.userEmail,
            type: "request",
            message: `Your meal request for "${
              request.mealTitle || "a meal"
            }" has been received.`,
            link: "/dashboard/requested-meals",
            meta: { requestId: result.insertedId, mealId: request.mealId },
          });
        } catch (e) {
          console.error("Notification (request created) failed:", e);
        }

        res.send(result);
      } catch (err) {
        res.status(500).send({ error: "Failed to save meal request" });
      }
    });

    app.get("/meals/:id/reviews", async (req, res) => {
      const { id } = req.params;

      try {
        const result = await reviewsCollection
          .find({ mealId: id })
          .sort({ postedAt: -1 })
          .toArray();

        res.send(result);
      } catch (err) {
        res.status(500).send({ error: "Failed to fetch reviews" });
      }
    });

    app.post("/meals/:id/reviews", async (req, res) => {
      const { id } = req.params;
      const review = req.body;

      try {
        const result = await reviewsCollection.insertOne({
          ...review,
          mealId: id,
          postedAt: new Date(),
        });

        const allReviews = await reviewsCollection
          .find({ mealId: id })
          .toArray();
        const totalRatings = allReviews.reduce(
          (sum, r) => sum + (r.rating || 0),
          0
        );
        const avgRating =
          allReviews.length > 0 ? totalRatings / allReviews.length : 0;

        // Optional: Update review count in meal
        await addMealsCollection.updateOne(
          { _id: new ObjectId(id) },
          {
            $inc: { reviews_count: 1 },
            $set: { rating: avgRating },
          }
        );

        res.send(result);
      } catch (err) {
        res.status(500).send({ error: "Failed to post review" });
      }
    });

    // Example route in Express.js
    app.get("/meal-of-the-day", async (req, res) => {
      try {
        const meal = await addMealsCollection
          .aggregate([{ $sample: { size: 1 } }])
          .toArray();

        res.send(meal[0]); // return one random meal
      } catch (err) {
        res.status(500).send({ error: "Failed to fetch Meal of the Day" });
      }
    });

    // my reviews route
    app.get("/my-reviews", async (req, res) => {
      const email = req.query.email;
      if (!email) return res.status(400).send({ error: "Email required" });

      try {
        const reviews = await reviewsCollection
          .find({ userEmail: email })
          .sort({ postedAt: -1 })
          .toArray();
        res.send(reviews);
      } catch (err) {
        res.status(500).send({ error: "Failed to fetch user reviews" });
      }
    });

    // deleted api
    app.delete("/reviews/:id", async (req, res) => {
      const id = req.params.id;
      try {
        const result = await reviewsCollection.deleteOne({
          _id: new ObjectId(id),
        });
        res.send({ success: true, message: "Review deleted" });
      } catch (err) {
        res.status(500).send({ error: "Failed to delete review" });
      }
    });

    // User Information  api
    // ✅ GET: Meal by ID
    app.get("/addMeals/:id", async (req, res) => {
      const { id } = req.params;
      const meal = await addMealsCollection.findOne({ _id: new ObjectId(id) });
      if (meal) res.send(meal);
      else res.status(404).send({ message: "Meal not found" });
    });

    // ✅ 1. Create Payment Intent
    app.post("/create-payment-intent", async (req, res) => {
      const { amount } = req.body;

      if (!amount) return res.status(400).json({ error: "Amount is required" });

      const paymentIntent = await stripe.paymentIntents.create({
        amount,
        currency: "usd",
        payment_method_types: ["card"],
      });

      res.send({
        clientSecret: paymentIntent.client_secret,
      });
    });

    // ✅ 2. Record Payment Info
    app.post("/payments", async (req, res) => {
      const payment = req.body;
      const result = await paymentsCollection.insertOne(payment);
      // 🔔 Notify user about successful payment
      try {
        await createNotification({
          email: payment.email,
          type: "payment",
          message: `Payment successful: ${payment.package || "Package"} ($${
            payment.amount || ""
          })`,
          link: "/dashboard/payment-history",
          meta: {
            paymentId: result.insertedId,
            package: payment.package,
            amount: payment.amount,
          },
        });
      } catch (e) {
        console.error("Notification (payment) failed:", e);
      }
      res.send(result);
    });

    // ✅ 3. Get Payment History by Email
    app.get("/payments", async (req, res) => {
      const email = req.query.email;
      if (!email) return res.status(400).json({ error: "Email required" });

      const result = await paymentsCollection
        .find({ email })
        .sort({ date: -1 }) // latest first
        .toArray();
      res.send(result);
    });

    // GET: fetch all meals (only selected fields)
    app.get("/allMeals", async (req, res) => {
      const sortBy = req.query.sortBy;
      let sortOptions = {};

      if (sortBy === "likes") {
        sortOptions = { likes: -1 };
      } else if (sortBy === "reviews") {
        sortOptions = { reviews_count: -1 };
      }

      try {
        const meals = await addMealsCollection
          .find(
            {},
            { projection: { title: 1, likes: 1, reviews_count: 1, rating: 1 } }
          )
          .sort(sortOptions)
          .toArray();

        res.send(meals);
      } catch (err) {
        res.status(500).send({ message: "Failed to fetch meals", error: err });
      }
    });

    // DELETE /meals/:id
    app.delete("/meals/:id", async (req, res) => {
      try {
        const id = req.params.id;
        const result = await addMealsCollection.deleteOne({
          _id: new ObjectId(id),
        });

        if (result.deletedCount === 0) {
          return res.status(404).send({ message: "Meal not found" });
        }

        res.send({ message: "Meal deleted successfully" });
      } catch (error) {
        console.error("Delete meal error:", error);
        res.status(500).send({ message: "Internal Server Error", error });
      }
    });
    // GET all requests
    app.get("/requested-meals-admin", async (req, res) => {
      try {
        const data = await mealRequestsCollection.find().toArray();
        res.send({ data });
      } catch (err) {
        console.error(err);
        res.status(500).send({ error: "Failed to fetch requested meals" });
      }
    });

    // requested meals user
    app.get("/requested-meals", async (req, res) => {
      try {
        const email = req.query.email;

        const query = email ? { userEmail: email } : {};

        const result = await mealRequestsCollection.find(query).toArray();

        res.send({ data: result });
      } catch (error) {
        res
          .status(500)
          .send({ message: "Failed to fetch requested meals", error });
      }
    });

    // rewuested meals
    app.patch("/requested-meals/serve/:id", async (req, res) => {
      const { id } = req.params;
      try {
        const result = await mealRequestsCollection.updateOne(
          { _id: new ObjectId(id) },
          { $set: { status: "delivered", servedAt: new Date() } }
        );

        if (result.modifiedCount === 0) {
          return res
            .status(404)
            .send({ success: false, message: "Request not found" });
        }

        // 🔔 Notify user (served)
        try {
          await createNotification({
            email: requestDoc.userEmail,
            type: "served",
            message: `Your meal "${
              requestDoc.mealTitle || "requested meal"
            }" has been served.`,
            link: "/dashboard/requested-meals",
            meta: { requestId: id, mealId: requestDoc.mealId },
          });
        } catch (e) {
          console.error("Notification (served) failed:", e);
        }

        res.send({ success: true, message: "Meal marked as delivered" });
      } catch (err) {
        console.error("Serve meal failed:", err);
        res
          .status(500)
          .send({ success: false, error: "Internal server error" });
      }
    });

    // POST: Add Upcoming Meal
    app.post("/upcoming-meals", async (req, res) => {
      const meal = {
        ...req.body,
        likes: 0,
        likedUsers: [],
        rating: 0,
        reviews_count: 0,
        createdAt: new Date(),
      };

      try {
        const result = await upcomingMealsCollection.insertOne(meal);
        res.send({ success: true, result });
      } catch (err) {
        res
          .status(500)
          .send({ success: false, error: "Failed to add upcoming meal" });
      }
    });

    // GET: All Upcoming Meals (Sorted by Likes)
    app.get("/upcoming-meals", async (req, res) => {
      try {
        const meals = await upcomingMealsCollection
          .find()
          .sort({ likes: -1 })
          .toArray();

        res.send(meals);
      } catch (err) {
        res.status(500).send({ error: "Failed to fetch upcoming meals" });
      }
    });

    // PATCH: Publish Meal
    app.patch("/upcoming-meals/:id/publish", async (req, res) => {
      const id = req.params.id;

      try {
        const meal = await upcomingMealsCollection.findOne({
          _id: new ObjectId(id),
        });
        if (!meal) return res.status(404).send({ message: "Meal not found" });

        // Insert into addMeals collection
        await addMealsCollection.insertOne(meal);

        // Delete from upcomingMeals collection
        await upcomingMealsCollection.deleteOne({ _id: new ObjectId(id) });

        res.send({ success: true, message: "Meal published successfully" });
      } catch (err) {
        res.status(500).send({ error: "Failed to publish meal" });
      }
    });

    app.patch("/upcoming-meals/:id/like", async (req, res) => {
      const { id } = req.params;
      const { email } = req.body;

      try {
        const meal = await upcomingMealsCollection.findOne({
          _id: new ObjectId(id),
        });

        if (!meal) {
          return res.status(404).send({ message: "Meal not found" });
        }

        if (meal.likedUsers?.includes(email)) {
          return res.status(409).send({ message: "Already liked" });
        }

        const updated = await upcomingMealsCollection.findOneAndUpdate(
          { _id: new ObjectId(id) },
          {
            $inc: { likes: 1 },
            $addToSet: { likedUsers: email },
          },
          { returnDocument: "after" }
        );

        res.send({
          success: true,
          message: "Liked successfully",
          updatedMeal: updated.value,
        });
      } catch (err) {
        console.error("Like update failed:", err);
        res.status(500).send({ error: "Failed to like meal" });
      }
    });

    //  admin dashboard all count

    //
    app.get("/payments/count", async (req, res) => {
      try {
        const count = await paymentsCollection.countDocuments();
        res.send({ count });
      } catch (error) {
        res.status(500).send({ error: "Failed to count payments" });
      }
    });

    app.get("/reviews/count", async (req, res) => {
      try {
        const count = await reviewsCollection.countDocuments();
        res.send({ count });
      } catch (err) {
        res.status(500).send({ error: "Failed to count reviews" });
      }
    });

    app.get("/meal-requests/count", async (req, res) => {
      try {
        const count = await mealRequestsCollection.countDocuments();
        res.send({ count });
      } catch (error) {
        console.error("Error counting meal requests:", error);
        res.status(500).send({ error: "Failed to count meal requests" });
      }
    });

    app.get("/upcoming-meals/count", async (req, res) => {
      const count = await upcomingMealsCollection.countDocuments();
      res.send({ count });
    });

    // PATCH /meal-requests/:id/status  { status: "approved" | "rejected" }
    app.patch("/meal-requests/:id/status", async (req, res) => {
      const { id } = req.params;
      const { status } = req.body; // approved | rejected

      if (!["approved", "rejected"].includes(status)) {
        return res.status(400).send({ message: "Invalid status" });
      }

      try {
        const requestDoc = await mealRequestsCollection.findOne({
          _id: new ObjectId(id),
        });
        if (!requestDoc)
          return res.status(404).send({ message: "Request not found" });

        const result = await mealRequestsCollection.updateOne(
          { _id: new ObjectId(id) },
          { $set: { status, updatedAt: new Date() } }
        );

        // 🔔 Notify user about approval / rejection
        try {
          await createNotification({
            email: requestDoc.userEmail,
            type: "approval",
            message:
              status === "approved"
                ? `Your meal request for "${
                    requestDoc.mealTitle || "a meal"
                  }" has been approved.`
                : `Your meal request for "${
                    requestDoc.mealTitle || "a meal"
                  }" has been rejected.`,
            link: "/dashboard/requested-meals",
            meta: { requestId: id, status },
          });
        } catch (e) {
          console.error("Notification (approval) failed:", e);
        }

        res.send({ success: true, result });
      } catch (err) {
        res.status(500).send({ message: "Failed to update status", err });
      }
    });

    // notifacations
    // Fast helper: create one notification
    const createNotification = async ({
      email,
      message,
      link = "/",
      type = "general", // payment | request | approval | served | general
      meta = {},
    }) => {
      if (!email || !message) return;
      await notificationsCollection.insertOne({
        email,
        message,
        link,
        type,
        meta,
        read: false,
        createdAt: new Date(),
      });
    };

    // GET /notifications?email=...&unreadOnly=1&limit=20
    app.get("/notifications", async (req, res) => {
      try {
        const { email, unreadOnly, limit = 30 } = req.query;
        if (!email)
          return res.status(400).send({ message: "email is required" });

        const query = { email };
        if (String(unreadOnly) === "1") query.read = false;

        const docs = await notificationsCollection
          .find(query)
          .sort({ createdAt: -1 })
          .limit(parseInt(limit))
          .toArray();

        res.send(docs);
      } catch (err) {
        res.status(500).send({ message: "Failed to fetch notifications", err });
      }
    });
    // PATCH /notifications/:id/read  -> mark single as read
    app.patch("/notifications/:id/read", async (req, res) => {
      try {
        const { id } = req.params;
        const result = await notificationsCollection.updateOne(
          { _id: new ObjectId(id) },
          { $set: { read: true, readAt: new Date() } }
        );
        res.send(result);
      } catch (err) {
        res.status(500).send({ message: "Failed to mark as read", err });
      }
    });

    // PATCH /notifications/read-all?email=...
    app.patch("/notifications/read-all", async (req, res) => {
      try {
        const { email } = req.query;
        if (!email)
          return res.status(400).send({ message: "email is required" });

        const result = await notificationsCollection.updateMany(
          { email, read: false },
          { $set: { read: true, readAt: new Date() } }
        );
        res.send(result);
      } catch (err) {
        res.status(500).send({ message: "Failed to mark all as read", err });
      }
    });

    // (Optional) DELETE /notifications/:id
    app.delete("/notifications/:id", async (req, res) => {
      try {
        const { id } = req.params;
        const result = await notificationsCollection.deleteOne({
          _id: new ObjectId(id),
        });
        res.send(result);
      } catch (err) {
        res.status(500).send({ message: "Failed to delete notification", err });
      }
    });

    // Confirm connection
    // await client.db("admin").command({ ping: 1 });
    // console.log("✅ Connected to MongoDB!");
  } catch (error) {
    // console.error("❌ MongoDB connection failed:", error);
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
