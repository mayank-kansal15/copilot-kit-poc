import express from "express";
import { requireDemoUser } from "./auth.js";
import { copilotkit } from "./copilotkit.js";

const app = express();

app.use("/api", requireDemoUser);
app.use(copilotkit);

const port = Number(process.env.PORT ?? 4000);
app.listen(port, () => console.log(`server listening on :${port}`));
