import express from "express";
import { requireDemoUser } from "./auth.js";
import { copilotkit } from "./copilotkit.js";
import { databaseUrl, openDb } from "./db.js";
import { ordersRouter } from "./routes.js";
import { seedIfEmpty } from "./seed.js";

const db = await openDb(databaseUrl());
await seedIfEmpty(db);

const app = express();

app.use("/api", requireDemoUser);
app.use("/api/orders", ordersRouter(db));
app.use(copilotkit);

const port = Number(process.env.PORT ?? 4000);
app.listen(port, () => console.log(`server listening on :${port}`));
