import dns from "node:dns";
dns.setServers(["8.8.8.8", "8.8.4.4"]);

import express from "express";
import cors from "cors";
import "dotenv/config";
import connectDB from "./config/db.js";
import { clerkMiddleware } from "@clerk/express";
import { verifyWebhook } from "@clerk/express/webhooks";
import { serve } from "inngest/express";
import { inngest, functions } from "./inngest/index.js";
import showRouter from "./routes/showRoutes.js";

const app = express();
const PORT = 3000;

await connectDB();

// Forward verified Clerk user events to Inngest.
app.post(
  "/api/webhooks/clerk",
  express.raw({ type: "application/json" }),
  async (req, res) => {
    try {
      const event = await verifyWebhook(req);
      const eventNames = {
        "user.created": "clerk/user.created",
        "user.updated": "clerk/user.updated",
        "user.deleted": "clerk/user.deleted",
      };
      const name = eventNames[event.type];

      if (name) await inngest.send({ name, data: event.data });
      res.sendStatus(200);
    } catch (error) {
      console.error("Clerk webhook failed:", error);
      res.sendStatus(400);
    }
  },
);

// Middleware
app.use(express.json());
app.use(cors());
app.use(clerkMiddleware());

// API routes
app.get("/", (req, res) => {
  res.send(`
    <body style="margin:0;background:#000;color:#00a88f;font:12px monospace;padding:16px">
      Server is Live!
    </body>
  `);
});
app.use("/api/inngest", serve({ client: inngest, functions }));
app.use("/api/show", showRouter);

app.listen(PORT, () => console.log(`Server Started at port ${PORT}`));
