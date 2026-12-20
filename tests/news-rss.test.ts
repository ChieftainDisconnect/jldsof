import { describe, expect, it } from "vitest";

import { parseRssFeed } from "@/lib/providers/news-rss";

const feed = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>Example Feed</title>
    <item>
      <title><![CDATA[Bitcoin ETF sees record inflows]]></title>
      <link>https://example.com/one</link>
      <pubDate>Mon, 31 Aug 2026 09:00:00 GMT</pubDate>
    </item>
    <item>
      <title>Ethereum upgrade ships on schedule</title>
      <link>https://example.com/two</link>
      <pubDate>Mon, 31 Aug 2026 08:00:00 GMT</pubDate>
    </item>
    <item>
      <title>Missing a link, should be dropped</title>
      <pubDate>Mon, 31 Aug 2026 07:00:00 GMT</pubDate>
    </item>
    <item>
      <title>Unparseable date, should be dropped</title>
      <link>https://example.com/four</link>
      <pubDate>sometime last week</pubDate>
    </item>
  </channel>
</rss>`;

const singleItemFeed = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <item>
      <title>Only one story today</title>
      <link>https://example.com/only</link>
      <pubDate>Mon, 31 Aug 2026 09:00:00 GMT</pubDate>
    </item>
  </channel>
</rss>`;

describe("parseRssFeed", () => {
  it("normalizes items and unwraps CDATA titles", () => {
    const items = parseRssFeed(feed, "CoinDesk");

    expect(items).toHaveLength(2);
    expect(items[0]).toEqual({
      title: "Bitcoin ETF sees record inflows",
      source: "CoinDesk",
      url: "https://example.com/one",
      publishedAt: "2026-08-31T09:00:00.000Z",
    });
  });

  it("drops items missing a link or carrying an unusable date", () => {
    const titles = parseRssFeed(feed, "CoinDesk").map((item) => item.title);

    expect(titles).not.toContain("Missing a link, should be dropped");
    expect(titles).not.toContain("Unparseable date, should be dropped");
  });

  it("handles a feed with exactly one item, which parses as an object not an array", () => {
    const items = parseRssFeed(singleItemFeed, "The Block");
    expect(items).toHaveLength(1);
    expect(items[0]?.source).toBe("The Block");
  });

  it("returns nothing for XML that is not an RSS document", () => {
    expect(parseRssFeed("<html><body>not a feed</body></html>", "CoinDesk")).toEqual([]);
  });
});
