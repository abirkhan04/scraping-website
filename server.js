// server.js

const express = require("express");
const puppeteer = require("puppeteer");

const app = express();
const PORT = 3000;

app.get("/books", async (req, res) => {
  let browser;

  try {
    browser = await puppeteer.launch({
      headless: true,
      args: [
        "--no-sandbox",
        "--disable-setuid-sandbox",
      ],
    });

    const page = await browser.newPage();

    await page.setViewport({
      width: 1400,
      height: 900,
    });

    await page.goto("https://bookbot.de/", {
      waitUntil: "networkidle2",
      timeout: 0,
    });

    // Auto scroll to load more books
    await autoScroll(page);

    // Wait for lazy loading
    await new Promise(resolve => setTimeout(resolve, 3000));

    // Extract book data
    const books = await page.evaluate(() => {
      const results = [];

      // Get all possible product cards
      const cards = document.querySelectorAll("a");

      cards.forEach((card) => {
        const text = card.innerText?.trim();

        if (!text) return;

        const lines = text
          .split("\n")
          .map((x) => x.trim())
          .filter(Boolean);

        // Heuristic extraction
        let title = null;
        let author = null;
        let price = null;
        let isbn = null;
        let quantity = 1;

        lines.forEach((line, index) => {
          // Price detection
          if (
            !price &&
            /€|\d+,\d{2}|\d+\.\d{2}/.test(line)
          ) {
            price = line;
          }

          // ISBN detection
          if (
            !isbn &&
            /(97(8|9))?\d{9}(\d|X)/.test(
              line.replace(/-/g, "")
            )
          ) {
            isbn = line;
          }
        });

        // Usually first line = title
        if (lines.length >= 1) {
          title = lines[0];
        }

        // Usually second line = author
        if (lines.length >= 2) {
          author = lines[1];
        }

        // Quantity if available
        const qtyMatch = text.match(
          /(\d+)\s*(stück|pieces|qty|quantity)/i
        );

        if (qtyMatch) {
          quantity = Number(qtyMatch[1]);
        }

        if (title && price) {
          results.push({
            title,
            author,
            price,
            quantity,
            isbn,
          });
        }
      });

      // Remove duplicates
      const unique = [];
      const seen = new Set();

      for (const item of results) {
        const key = item.title + item.author;

        if (!seen.has(key)) {
          seen.add(key);
          unique.push(item);
        }
      }

      return unique;
    });

    res.json({
      total: books.length,
      books,
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      error: error.message,
    });
  } finally {
    if (browser) {
      await browser.close();
    }
  }
});

async function autoScroll(page) {
  await page.evaluate(async () => {
    await new Promise((resolve) => {
      let totalHeight = 0;
      const distance = 500;
      const maxScrolls = 50;

      let scrolls = 0;

      const timer = setInterval(() => {
        window.scrollBy(0, distance);

        totalHeight += distance;
        scrolls++;

        if (
          scrolls >= maxScrolls ||
          totalHeight >= document.body.scrollHeight
        ) {
          clearInterval(timer);
          resolve();
        }
      }, 400);
    });
  });
}

app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});