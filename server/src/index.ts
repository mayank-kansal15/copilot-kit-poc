import express from "express";
import { requireDemoUser } from "./auth.js";
import { copilotkit } from "./copilotkit.js";
import { openDb } from "./db.js";
import { ordersRouter } from "./routes.js";
import { seedIfEmpty } from "./seed.js";

const db = openDb(process.env.DB_FILE ?? "orders.db");
seedIfEmpty(db);

const app = express();

app.use("/api", requireDemoUser);
app.use("/api/orders", ordersRouter(db));
app.use(copilotkit);

const port = Number(process.env.PORT ?? 4000);
app.listen(port, () => console.log(`server listening on :${port}`));
