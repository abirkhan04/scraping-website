// server.js

require("dotenv").config();

const express = require("express");
const puppeteer = require("puppeteer");
const Groq = require("groq-sdk");

const app = express();

app.use(express.json({ limit: "10mb" }));

const PORT = 3000;

const groq = new Groq({
  apiKey: process.env.GROQ_API_KEY,
});

// ---------------------------------------------------
// SCRAPE BOOKS API
// ---------------------------------------------------

app.post("/scrape-books", async (req, res) => {
  const { url } = req.body;

  if (!url) {
    return res.status(400).json({
      success: false,
      error: "URL is required",
    });
  }

  let browser;

  try {
    browser = await puppeteer.launch({
      headless: "new",

      args: [
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-dev-shm-usage",
      ],
    });

    const page = await browser.newPage();

    await page.setViewport({
      width: 1440,
      height: 900,
    });

    // Human-like browser
    await page.setUserAgent(
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36"
    );

    console.log("Opening:", url);

    await page.goto(url, {
      waitUntil: "networkidle2",
      timeout: 0,
    });

    // small human behavior
    await page.mouse.move(100, 100);

    // auto scroll
    await autoScroll(page);

    // wait lazy load
    await sleep(3000);

    // GET FULL VISIBLE TEXT
    const visibleText = await page.evaluate(() => {
      return document.body.innerText;
    });

    console.log(
      "Captured text length:",
      visibleText.length
    );

    // SEND TO GROQ
    const books = await cleanWithGroq(
      visibleText.slice(0, 50000)
    );

    res.json({
      success: true,
      total: books.length,
      books,
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      success: false,
      error: error.message,
    });
  } finally {
    if (browser) {
      await browser.close();
    }
  }
});

// ---------------------------------------------------
// GROQ CLEANER
// ---------------------------------------------------

async function cleanWithGroq(rawData) {
  const prompt = `
You are an AI that extracts bookstore products.

Extract ONLY real books/products from the provided text.

Rules:
- Ignore menus
- Ignore navigation
- Ignore filters
- Ignore ads
- Ignore discount banners
- Ignore category names
- Ignore footer text
- Ignore login/signup/cart text
- Ignore promotional text like:
  - "10 für 10 €"
  - "Nur 1 €"
  - discounts
  - campaigns
- Remove duplicates
- Return ONLY valid JSON
- No markdown
- No explanation

Extract:
- title
- author
- price
- quantity
- isbn

ISBN Rules:
- Extract ISBN-10 or ISBN-13 if available
- Remove spaces/hyphens
- Return null if unavailable

Format:

[
  {
    "title": "Book Name",
    "author": "Author Name",
    "price": "12.99 EUR",
    "quantity": 1,
    "isbn": "9783161484100"
  }
]

If missing:
- author => null
- price => null
- quantity => null
- isbn => null

DATA:
${rawData}
`;

  try {
    const completion =
      await groq.chat.completions.create({
        model: "llama-3.3-70b-versatile",

        messages: [
          {
            role: "user",
            content: prompt,
          },
        ],

        temperature: 0,

        response_format: {
          type: "json_object",
        },
      });

    const content =
      completion.choices[0]?.message?.content || "{}";

    let parsed;

    try {
      parsed = JSON.parse(content);
    } catch {
      return [];
    }

    const books = Array.isArray(parsed)
      ? parsed
      : parsed.books || [];

    // normalize
    return books.map((book) => ({
      title: book.title || null,
      author: book.author || null,
      price: book.price || null,
      quantity: book.quantity || null,

      isbn: book.isbn
        ? String(book.isbn).replace(
            /[-\s]/g,
            ""
          )
        : null,
    }));
  } catch (err) {
    console.error("Groq error:", err);
    return [];
  }
}

// ---------------------------------------------------
// AUTO SCROLL
// ---------------------------------------------------

async function autoScroll(page) {
  await page.evaluate(async () => {
    await new Promise((resolve) => {
      let totalHeight = 0;

      const distance = 1000;

      const timer = setInterval(() => {
        window.scrollBy(0, distance);

        totalHeight += distance;

        if (totalHeight >= 30000) {
          clearInterval(timer);
          resolve();
        }
      }, 700);
    });
  });
}

// ---------------------------------------------------
// SLEEP
// ---------------------------------------------------

function sleep(ms) {
  return new Promise((resolve) =>
    setTimeout(resolve, ms)
  );
}

// ---------------------------------------------------
// START SERVER
// ---------------------------------------------------

app.listen(PORT, () => {
  console.log(
    `Server running on http://localhost:${PORT}`
  );
});