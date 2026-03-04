// server.ts
import express from "express";
import { createServer as createViteServer } from "vite";
import multer from "multer";
import path from "path";
import fs from "fs-extra";
import cors from "cors";
import Database from "better-sqlite3";
import { fileURLToPath } from "url";
var __filename = fileURLToPath(import.meta.url);
var __dirname = path.dirname(__filename);
var db = new Database(path.join(__dirname, "products.db"));
db.exec(`
  CREATE TABLE IF NOT EXISTS products (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    price REAL NOT NULL,
    image TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);
var isSeeded = db.prepare("SELECT value FROM settings WHERE key = 'initial_seed'").get();
if (!isSeeded) {
  const count = db.prepare("SELECT COUNT(*) as count FROM products").get();
  if (count.count === 0) {
    console.log("Seeding initial products into database...");
    const defaultProducts = [
      { id: "1", name: "Premium Ruled Notebook", category: "Stationary", price: 120, image: "https://picsum.photos/seed/notebook/400/400" },
      { id: "2", name: "Color Pen Set (12 Pcs)", category: "Stationary", price: 150, image: "https://picsum.photos/seed/pens/400/400" },
      { id: "3", name: "Birthday Gift Box", category: "Fancy", price: 450, image: "https://picsum.photos/seed/giftbox/400/400" },
      { id: "4", name: "Cute Teddy Bear", category: "Fancy", price: 600, image: "https://picsum.photos/seed/teddy/400/400" }
    ];
    const insert = db.prepare("INSERT INTO products (id, name, category, price, image) VALUES (?, ?, ?, ?, ?)");
    const insertMany = db.transaction((products) => {
      for (const p of products) insert.run(p.id, p.name, p.category, p.price, p.image);
    });
    insertMany(defaultProducts);
  }
  db.prepare("INSERT INTO settings (key, value) VALUES ('initial_seed', 'true')").run();
}
var passExists = db.prepare("SELECT value FROM settings WHERE key = 'admin_password'").get();
if (!passExists) {
  db.prepare("INSERT INTO settings (key, value) VALUES ('admin_password', 'rappani123')").run();
}
async function startServer() {
  const app = express();
  const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3e3;
  app.use(cors());
  app.use(express.json({ limit: "50mb" }));
  const uploadsDir = path.join(__dirname, "public", "uploads");
  await fs.ensureDir(uploadsDir);
  const storage = multer.diskStorage({
    destination: (req, file, cb) => {
      cb(null, uploadsDir);
    },
    filename: (req, file, cb) => {
      const uniqueSuffix = Date.now() + "-" + Math.round(Math.random() * 1e9);
      cb(null, uniqueSuffix + path.extname(file.originalname));
    }
  });
  const upload = multer({ storage });
  app.post("/api/auth/login", (req, res) => {
    const { password } = req.body;
    const setting = db.prepare("SELECT value FROM settings WHERE key = 'admin_password'").get();
    if (password === setting.value) {
      res.json({ success: true });
    } else {
      res.status(401).json({ success: false, error: "Invalid password" });
    }
  });
  app.post("/api/auth/change-password", (req, res) => {
    const { currentPassword, newPassword } = req.body;
    const setting = db.prepare("SELECT value FROM settings WHERE key = 'admin_password'").get();
    if (currentPassword !== setting.value) {
      return res.status(401).json({ success: false, error: "Current password incorrect" });
    }
    db.prepare("UPDATE settings SET value = ? WHERE key = 'admin_password'").run(newPassword);
    res.json({ success: true });
  });
  app.get("/api/products", (req, res) => {
    const products = db.prepare("SELECT * FROM products").all();
    res.json(products);
  });
  app.post("/api/products", (req, res) => {
    const { id, name, category, price, image } = req.body;
    const stmt = db.prepare("INSERT INTO products (id, name, category, price, image) VALUES (?, ?, ?, ?, ?)");
    stmt.run(id, name, category, price, image);
    res.json({ success: true });
  });
  app.put("/api/products/:id", (req, res) => {
    const { id } = req.params;
    const { name, category, price, image } = req.body;
    const stmt = db.prepare("UPDATE products SET name = ?, category = ?, price = ?, image = ? WHERE id = ?");
    stmt.run(name, category, price, image, id);
    res.json({ success: true });
  });
  app.delete("/api/products/:id", (req, res) => {
    const id = req.params.id.trim();
    console.log(`[SERVER] DELETE request for ID: "${id}"`);
    try {
      const stmt = db.prepare("DELETE FROM products WHERE id = ?");
      const info = stmt.run(id);
      console.log(`[SERVER] Delete result for "${id}": ${info.changes} rows affected`);
      if (info.changes === 0) {
        const exists = db.prepare("SELECT id FROM products WHERE id = ?").get(id);
        if (!exists) {
          console.warn(`[SERVER] Product with ID "${id}" not found in database.`);
          return res.status(404).json({ success: false, error: "Product not found" });
        } else {
          console.error(`[SERVER] DELETE failed for existing ID "${id}"! This shouldn't happen.`);
          return res.status(500).json({ success: false, error: "Delete failed unexpectedly" });
        }
      }
      res.json({ success: true, changes: info.changes });
    } catch (err) {
      console.error("[SERVER] Delete error:", err);
      res.status(500).json({ success: false, error: "Internal server error" });
    }
  });
  app.post("/api/upload", upload.single("image"), (req, res) => {
    if (!req.file) {
      return res.status(400).json({ error: "No file uploaded" });
    }
    const imageUrl = `/uploads/${req.file.filename}`;
    res.json({ imageUrl });
  });
  app.use("/uploads", express.static(uploadsDir));
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(__dirname, "dist")));
    app.get("*", (req, res) => {
      res.sendFile(path.join(__dirname, "dist", "index.html"));
    });
  }
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}
startServer();
