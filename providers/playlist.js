const titleKey = value => String(value ?? "").normalize("NFKD").toLowerCase()
  .replace(/ı/g, "i").replace(/\p{M}/gu, "").replace(/[^\p{L}\p{N}]/gu, "");

module.exports = { titleKey };
