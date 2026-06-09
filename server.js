require("dotenv").config();

const path = require("path");
const fs = require("fs/promises");
const express = require("express");
const session = require("express-session");
const bcrypt = require("bcryptjs");
const mysql = require("mysql2/promise");

const app = express();
const port = Number(process.env.PORT || 5173);
const rootDir = __dirname;
const dataDir = path.join(rootDir, "data");
const localUsersFile = path.join(dataDir, "users.json");

const dbConfig = {
  host: process.env.DB_HOST || "127.0.0.1",
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || "root",
  password: process.env.DB_PASSWORD || "",
  database: process.env.DB_NAME || "renhub",
  waitForConnections: true,
  connectionLimit: 10,
};

const pool = mysql.createPool(dbConfig);
let databaseReady = false;
let localStoreReady = false;

app.use(express.json());
app.use(
  session({
    name: "renhub.sid",
    secret: process.env.SESSION_SECRET || "dev-renhub-change-me",
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: "lax",
      secure: false,
      maxAge: 1000 * 60 * 60 * 24 * 7,
    },
  }),
);

app.use("/assets", express.static(path.join(rootDir, "assets")));
app.get("/styles.css", (_req, res) => res.sendFile(path.join(rootDir, "styles.css")));
app.get("/script.js", (_req, res) => res.sendFile(path.join(rootDir, "script.js")));
app.get("/", (_req, res) => res.sendFile(path.join(rootDir, "index.html")));
app.get("/index.html", (_req, res) => res.sendFile(path.join(rootDir, "index.html")));

function publicUser(user) {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    planName: user.plan_name || user.planName,
    discordName: user.discord_name || user.discordName,
    createdAt: user.created_at || user.createdAt,
  };
}

function requireAuth(req, res, next) {
  if (!req.session.userId) {
    res.status(401).json({ message: "Please sign in first." });
    return;
  }

  next();
}

async function findUserById(id) {
  if (!databaseReady) {
    const users = await readLocalUsers();
    return users.find((user) => user.id === Number(id)) || null;
  }

  const [rows] = await pool.execute(
    "SELECT id, username, email, plan_name, discord_name, created_at FROM users WHERE id = ?",
    [id],
  );
  return rows[0] || null;
}

async function ensureLocalStore() {
  await fs.mkdir(dataDir, { recursive: true });

  try {
    await fs.access(localUsersFile);
  } catch (_error) {
    await fs.writeFile(localUsersFile, "[]\n", "utf8");
  }

  localStoreReady = true;
}

async function readLocalUsers() {
  if (!localStoreReady) {
    await ensureLocalStore();
  }

  const raw = await fs.readFile(localUsersFile, "utf8");
  return JSON.parse(raw || "[]");
}

async function writeLocalUsers(users) {
  if (!localStoreReady) {
    await ensureLocalStore();
  }

  await fs.writeFile(localUsersFile, `${JSON.stringify(users, null, 2)}\n`, "utf8");
}

async function createLocalUser({ username, email, passwordHash }) {
  const users = await readLocalUsers();
  const exists = users.some(
    (user) => user.email.toLowerCase() === email || user.username.toLowerCase() === username.toLowerCase(),
  );

  if (exists) {
    const error = new Error("Email or username is already registered.");
    error.code = "LOCAL_DUP_ENTRY";
    throw error;
  }

  const now = new Date().toISOString();
  const nextId = users.reduce((max, user) => Math.max(max, user.id), 0) + 1;
  const user = {
    id: nextId,
    username,
    email,
    password_hash: passwordHash,
    plan_name: "Free",
    discord_name: null,
    created_at: now,
  };

  users.push(user);
  await writeLocalUsers(users);
  return user;
}

async function ensureTables() {
  await pool.execute(`
    CREATE TABLE IF NOT EXISTS users (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT,
      username VARCHAR(32) NOT NULL,
      email VARCHAR(255) NOT NULL,
      password_hash VARCHAR(255) NOT NULL,
      plan_name VARCHAR(32) NOT NULL DEFAULT 'Free',
      discord_name VARCHAR(64) DEFAULT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY users_email_unique (email),
      UNIQUE KEY users_username_unique (username)
    )
  `);
  databaseReady = true;
}

app.get("/api/health", async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    databaseReady = true;
    res.json({ ok: true, database: dbConfig.database });
  } catch (error) {
    databaseReady = false;
    await ensureLocalStore();
    res.json({
      ok: true,
      database: "local-file",
      mysql: false,
      message: "MySQL is not connected. Using local fallback storage.",
    });
  }
});

app.use("/api", (req, res, next) => {
  next();
});

app.get("/api/account", requireAuth, async (req, res, next) => {
  try {
    const user = await findUserById(req.session.userId);
    if (!user) {
      req.session.destroy(() => {});
      res.status(401).json({ message: "Session expired. Please sign in again." });
      return;
    }

    res.json({ user: publicUser(user) });
  } catch (error) {
    next(error);
  }
});

app.post("/api/auth/register", async (req, res, next) => {
  try {
    const username = String(req.body.username || "").trim();
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");

    if (username.length < 3 || username.length > 32) {
      res.status(400).json({ message: "Username must be 3-32 characters." });
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ message: "Enter a valid email." });
      return;
    }

    if (password.length < 6) {
      res.status(400).json({ message: "Password must be at least 6 characters." });
      return;
    }

    const passwordHash = await bcrypt.hash(password, 12);
    let user;
    if (databaseReady) {
      const [result] = await pool.execute(
        "INSERT INTO users (username, email, password_hash) VALUES (?, ?, ?)",
        [username, email, passwordHash],
      );
      user = await findUserById(result.insertId);
    } else {
      user = await createLocalUser({ username, email, passwordHash });
    }

    req.session.userId = user.id;
    res.status(201).json({ user: publicUser(user) });
  } catch (error) {
    if (error.code === "ER_DUP_ENTRY" || error.code === "LOCAL_DUP_ENTRY") {
      res.status(409).json({ message: "Email or username is already registered." });
      return;
    }

    next(error);
  }
});

app.post("/api/auth/login", async (req, res, next) => {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");

    let user;
    if (databaseReady) {
      const [rows] = await pool.execute(
        "SELECT id, username, email, password_hash, plan_name, discord_name, created_at FROM users WHERE email = ?",
        [email],
      );
      user = rows[0];
    } else {
      const users = await readLocalUsers();
      user = users.find((candidate) => candidate.email.toLowerCase() === email);
    }

    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      res.status(401).json({ message: "Invalid email or password." });
      return;
    }

    req.session.userId = user.id;
    res.json({ user: publicUser(user) });
  } catch (error) {
    next(error);
  }
});

app.post("/api/auth/logout", requireAuth, (req, res) => {
  req.session.destroy(() => {
    res.clearCookie("renhub.sid");
    res.json({ ok: true });
  });
});

app.patch("/api/account", requireAuth, async (req, res, next) => {
  try {
    const discordName = String(req.body.discordName || "").trim().slice(0, 64) || null;
    if (databaseReady) {
      await pool.execute("UPDATE users SET discord_name = ? WHERE id = ?", [
        discordName,
        req.session.userId,
      ]);
    } else {
      const users = await readLocalUsers();
      const user = users.find((candidate) => candidate.id === Number(req.session.userId));

      if (user) {
        user.discord_name = discordName;
        await writeLocalUsers(users);
      }
    }

    const user = await findUserById(req.session.userId);
    res.json({ user: publicUser(user) });
  } catch (error) {
    next(error);
  }
});

app.use((error, _req, res, _next) => {
  console.error(error);
  if (
    error.code === "ECONNREFUSED" ||
    error.code === "PROTOCOL_CONNECTION_LOST" ||
    error.code === "ER_BAD_DB_ERROR"
  ) {
    databaseReady = false;
    res.status(503).json({ message: "Database connection failed. Reload and try again." });
    return;
  }

  res.status(500).json({ message: "Server error. Check MySQL connection and logs." });
});

async function start() {
  try {
    await ensureTables();
  } catch (error) {
    databaseReady = false;
    await ensureLocalStore();
    console.warn("RenHub server is starting without a database connection.");
    console.warn("Start MySQL and create the database with schema.sql to use MySQL.");
    console.warn("Using local fallback storage at data/users.json.");
    console.warn(error.message);
  }

  app.listen(port, () => {
    console.log(`RenHub server running at http://127.0.0.1:${port}`);
  });
}

start();
