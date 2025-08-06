process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";

import Parser from "rss-parser";
import { extract } from "@extractus/article-extractor";
import sanitizeHtml from "sanitize-html";
import { writeFileSync } from "fs";
import { execSync } from "child_process";
import nodemailer from "nodemailer";

const FEED_URL = "https://www.inquirer.net/feed/";
const DAYS_BACK = 1;
const GMAIL_USER = process.env.GMAIL_USER;
const GMAIL_PASS = process.env.GMAIL_PASS;
const KINDLE_EMAIL = process.env.KINDLE_EMAIL;
const CALIBRE_CONVERT = "ebook-convert";

const ALLOWED_TAGS = [
  "p", "br", "strong", "em", "b", "i", "u", "blockquote",
  "ul", "ol", "li", "h1", "h2", "h3", "h4", "h5", "h6",
  "img", "a"
];
const ALLOWED_ATTRS = { a: ["href"], img: ["src", "alt"] };

function sanitize(content) {
  return sanitizeHtml(content, {
    allowedTags: ALLOWED_TAGS,
    allowedAttributes: ALLOWED_ATTRS,
    transformTags: {
      img: (tagName, attribs) => {
        if (attribs.src && attribs.src.startsWith("//")) {
          attribs.src = "https:" + attribs.src;
        }
        return { tagName, attribs };
      }
    }
  });
}

async function generateAndSendEPUB() {
  const parser = new Parser();
  const cutoff = Date.now() - DAYS_BACK * 24 * 60 * 60 * 1000;
  let articles = [];

  try {
    const feed = await parser.parseURL(FEED_URL);

    for (const item of feed.items) {
      const pubDate = item.pubDate ? new Date(item.pubDate).getTime() : null;
      if (!pubDate || pubDate < cutoff) continue;

      let fullContent = item.content || item.contentSnippet || "";
      try {
        const article = await extract(item.link);
        if (article?.content) fullContent = article.content;
      } catch (err) {
        console.warn(`⚠️ Could not extract: ${item.link} — ${err.message}`);
      }

      articles.push({
        title: item.title,
        date: pubDate,
        content: sanitize(fullContent)
      });
    }
  } catch (err) {
    console.error(`❌ Could not fetch feed: ${FEED_URL} — ${err.message}`);
    return;
  }

  articles.sort((a, b) => b.date - a.date);

  if (articles.length === 0) {
    console.log("No articles found in the past day.");
    return;
  }

  const htmlBody = `
    <html>
    <body style="font-family: serif; font-size: 1.1em; line-height: 1.5; margin: 5%;">
      <h1>Inquirer News – Past ${DAYS_BACK} Day</h1>
      <hr/>
      ${articles.map(a => `
        <h2>${a.title}</h2>
        <small>${new Date(a.date).toDateString()}</small>
        ${a.content}
        <hr/>
      `).join("\n")}
    </body>
    </html>
  `;

  writeFileSync("inquirer.html", htmlBody);

  const timestamp = new Date().toISOString().replace(/T/, " ").replace(/\..+/, "");

  execSync(`${CALIBRE_CONVERT} inquirer.html inquirer.epub \
    --title "Inquirer News – ${timestamp}" \
    --authors "Inquirer.net" \
    --chapter "//h2"`);

  const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: { user: GMAIL_USER, pass: GMAIL_PASS }
  });

  await transporter.sendMail({
    from: GMAIL_USER,
    to: KINDLE_EMAIL,
    subject: `Inquirer News – ${timestamp}`,
    text: "Attached is the past day of Inquirer news stories.",
    attachments: [{ filename: "inquirer.epub", path: "./inquirer.epub" }]
  });

  console.log(`✅ Sent ${articles.length} Inquirer articles as EPUB to Kindle!`);
}

// Run when deployed
generateAndSendEPUB();
