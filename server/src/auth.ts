import type { NextFunction, Request, Response } from "express";

// Demo auth: two fake support agents, identified by the x-demo-user header.
export const DEMO_USERS = ["alice", "bob"] as const;

export function requireDemoUser(req: Request, res: Response, next: NextFunction) {
  const user = req.header("x-demo-user");
  if (!user || !(DEMO_USERS as readonly string[]).includes(user)) {
    res.status(401).json({ error: "Missing or unknown x-demo-user" });
    return;
  }
  next();
}
