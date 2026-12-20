"use strict";

function originFor(value) {
  if (!value) return undefined;
  const url = new URL(value);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.username || url.password || url.search || url.hash || url.pathname !== "/" ||
      !(url.protocol === "https:" || (local && url.protocol === "http:"))) {
    throw new Error("Use an HTTPS origin without path, credentials or parameters");
  }
  return url.origin;
}

module.exports = { originFor };
