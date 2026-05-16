// server.js

import express from "express";
import axios from "axios";
import * as cheerio from "cheerio";
import dotenv from "dotenv";
import Groq from "groq-sdk";

dotenv.config();

const app = express();

app.use(express.json());

const groq = new Groq({
  apiKey: process.env.GROQ_API_KEY,
});

const PORT = process.env.PORT || 3000;

/**
 * Fetch HTML
 */
async function fetchHTML(url) {
  const response = await axios.get(url, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/125 Safari/537.36",
    },
  });

  return response.data;
}

/**
 * Extract possible book + author data
 */
function extractRawBookData(html) {
  const $ = cheerio.load(html);

  const rawData = [];

  /**
   * Collect text from many possible elements
   */
  $("a, div, span, h1, h2, h3, h4, p").each((_, el) => {
    const text = $(el).text().trim();

    if (!text) return;

    if (text.length < 5) return;
    if (text.length > 250) return;

    const lower = text.toLowerCase();

    const ignoreWords = [
      "login",
      "konto",
      "hilfe",
      "agb",
      "kontakt",
      "cookie",
      "datenschutz",
      "home",
      "warenkorb",
      "registrieren",
      "anmelden",
      "suchen",
    ];

    if (ignoreWords.some((w) => lower.includes(w))) {
      return;
    }

    rawData.push(text);
  });

  return [...new Set(rawData)];
}

/**
 * Clean with Groq
 */
async function cleanWithGroq(rawData) {
  const prompt = `
You are an AI that extracts bookstore products.

Extract ONLY real books from the provided text.

Rules:
- Ignore menus, navigation, filters, categories, ads, footer text
- Remove duplicates
- Return ONLY a valid JSON array
- No markdown
- No explanation
- Include:
  - title
  - author
  - price
  - quantity
  - isbn

ISBN Rules:
- Extract ISBN-10 or ISBN-13 if available
- Remove spaces and hyphens from ISBN
- If ISBN is missing return null

Format:

[
  {
    "title": "Book Name",
    "author": "Author Name",
    "price": "12.99 EUR",
    "quantity": 5,
    "isbn": "9783161484100"
  }
]

If author is missing:
"author": null

If quantity is missing:
"quantity": null

If price is missing:
"price": null

If isbn is missing:
"isbn": null

Data:
${typeof rawData === "string"
  ? rawData
  : JSON.stringify(rawData).slice(0, 15000)}
`;

  try {
    const completion = await groq.chat.completions.create({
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
      completion.choices[0]?.message?.content || "[]";

    const parsed = JSON.parse(content);

    const books = Array.isArray(parsed)
      ? parsed
      : parsed.books || [];

    // Normalize ISBN
    return books.map((book) => ({
      ...book,
      isbn: book?.isbn
        ? String(book.isbn).replace(/[-\s]/g, "")
        : null,
    }));
  } catch (err) {
    console.error("Groq extraction error:", err);
    return [];
  }
}

/**
 * Health
 */
app.get("/", (req, res) => {
  res.json({
    success: true,
    message: "Book + Author Scraper API Running",
  });
});

/**
 * Main API
 */
app.post("/scrape-books", async (req, res) => {
  try {
    const { url } = req.body;

    if (!url) {
      return res.status(400).json({
        success: false,
        message: "URL is required",
      });
    }

    /**
     * Step 1: Fetch HTML
     */
    const html = await fetchHTML(url);

    /**
     * Step 2: Extract raw data
     */
    const rawData = extractRawBookData(html);

    /**
     * Step 3: AI cleanup
     */
    const cleaned = await cleanWithGroq(rawData);

    let books = [];

    try {
      books = JSON.parse(cleaned);
    } catch {
      books = cleaned;
    }

    return res.json({
      success: true,
      totalRawItems: rawData.length,
      totalBooks: Array.isArray(books) ? books.length : 0,
      data: books,
    });
  } catch (error) {
    console.error(error);

    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
});

/**
 * Start server
 */
app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});