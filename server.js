// server.js

require("dotenv").config();

const express = require("express");
const puppeteer = require("puppeteer-extra");
const StealthPlugin = require("puppeteer-extra-plugin-stealth");
const Groq = require("groq-sdk");

puppeteer.use(StealthPlugin());

const app = express();

app.use(express.json({ limit: "10mb" }));

const PORT = process.env.PORT || 3000;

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
        "--disable-gpu",
      ],
    });

    const page = await browser.newPage();

    // -----------------------------------------
    // Anti-bot improvements
    // -----------------------------------------

    await page.setUserAgent(
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36"
    );

    await page.setExtraHTTPHeaders({
      "accept-language": "en-US,en;q=0.9",
    });

    await page.evaluateOnNewDocument(() => {
      Object.defineProperty(navigator, "webdriver", {
        get: () => false,
      });
    });

    console.log("Opening:", url);

    await page.goto(url, {
      waitUntil: "domcontentloaded",
      timeout: 0,
    });

    // -----------------------------------------
    // Human-like behavior
    // -----------------------------------------

    await page.mouse.move(200, 300);

    await sleep(1000);

    await page.mouse.move(500, 600);

    await sleep(1000);

    await page.mouse.wheel({
      deltaY: 1200,
    });

    await sleep(2000);

    // -----------------------------------------
    // Auto Scroll
    // -----------------------------------------

    await autoScroll(page);

    await sleep(3000);

    // -----------------------------------------
    // Extract probable products
    // -----------------------------------------

    const productTexts = await page.evaluate(() => {
      const results = [];

      const elements = document.querySelectorAll(
        "article, div, li"
      );

      elements.forEach((el) => {
        const text = el.innerText?.trim();

        if (!text) return;

        // probable product/book
        if (
          text.includes("€") &&
          text.length > 20 &&
          text.length < 1000
        ) {
          results.push(text);
        }
      });

      return [...new Set(results)];
    });

    console.log(
      "Candidate products:",
      productTexts.length
    );

    const combinedText = productTexts.join("\n\n");

    // -----------------------------------------
    // Send to Groq
    // -----------------------------------------

    const books = await cleanWithGroq(
      combinedText.slice(0, 50000)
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
- Ignore banners
- Ignore category names
- Ignore footer text
- Ignore login/signup/cart text
- Ignore promotional text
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

Return format:

{
  "books": [
    {
      "title": "Book Name",
      "author": "Author Name",
      "price": "12.99 EUR",
      "quantity": 1,
      "isbn": "9783161484100"
    }
  ]
}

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

    const books = parsed.books || [];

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