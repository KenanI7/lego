(function () {
  "use strict";

  var T = {
    en: {
      title: "My LEGO Wishlist",
      rule: "📜 All items outside the scope of this list require verbal or written confirmation by yours truly.",
      intro: "Anything from this list makes me happy 🙂 Tap a shop to open the set there.",
      checked: "Prices checked automatically every morning · last check {d}",
      search: "Search by name or set number…",
      all: "All",
      price: "Price:",
      anyPrice: "Any",
      under: "Under {n}",
      onSale: "🔥 On sale",
      sortBy: "Sort:",
      sortTop: "On sale, then most expensive",
      sortCheap: "Cheapest first",
      sortDear: "Most expensive first",
      showing: "{n} of {t} sets",
      pieces: "pcs",
      best: "Best price",
      saleTag: "Sale",
      notLocal: "Not in Sarajevo shops right now.",
      euRef: "lego.com EU price ≈ <b>{bam}</b> (€{eur})",
      stale: "price from {d}, shop didn't respond",
      bannerOne: "🔥 1 set is on sale right now",
      bannerMany: "🔥 {n} sets are on sale right now",
      bannerSub: "Tap to see them",
      bannerOff: "Showing sales only · tap to show everything",
      empty: "Nothing found. Try another name or set number.",
      footer: "Prices come from the Svijet Kockica and Dexy Co Kids web shops and are checked once a day, so the price in the shop can be a bit different."
    },
    bs: {
      title: "Moja LEGO lista želja",
      rule: "📜 Sve što nije na ovoj listi zahtijeva usmenu ili pismenu potvrdu od mene lično.",
      intro: "Šta god izabereš s ove liste, bit ću sretan 🙂 Klikni na prodavnicu da otvoriš set.",
      checked: "Cijene se provjeravaju automatski svako jutro · zadnja provjera {d}",
      search: "Traži po nazivu ili broju seta…",
      all: "Sve",
      price: "Cijena:",
      anyPrice: "Sve",
      under: "Do {n}",
      onSale: "🔥 Na akciji",
      sortBy: "Poredaj:",
      sortTop: "Akcije, pa najskuplje",
      sortCheap: "Najjeftinije prvo",
      sortDear: "Najskuplje prvo",
      showing: "{n} od {t}",
      pieces: "kockica",
      best: "Najbolja cijena",
      saleTag: "Akcija",
      notLocal: "Trenutno nema u prodavnicama u Sarajevu.",
      euRef: "lego.com EU cijena ≈ <b>{bam}</b> (€{eur})",
      stale: "cijena od {d}, prodavnica se nije javila",
      bannerOne: "🔥 1 set je trenutno na akciji",
      bannerFew: "🔥 {n} seta su trenutno na akciji",
      bannerMany: "🔥 {n} setova je trenutno na akciji",
      bannerSub: "Klikni da vidiš akcije",
      bannerOff: "Prikazane samo akcije · klikni za sve",
      empty: "Ništa nije pronađeno. Probaj drugi naziv ili broj seta.",
      footer: "Cijene su sa web shopova Svijet Kockica i Dexy Co Kids i provjeravaju se jednom dnevno, pa cijena u radnji može biti malo drugačija."
    }
  };

  var $ = function (id) { return document.getElementById(id); };
  var state = {
    lang: localStorage.getItem("lang") || (/^(bs|hr|sr)/i.test(navigator.language || "") ? "bs" : "en"),
    q: "",
    theme: "",
    price: -1,
    saleOnly: false,
    sort: "top"
  };
  var data = { sets: [] };

  function t(key, vars) {
    var s = (T[state.lang][key] != null ? T[state.lang][key] : T.en[key]) || "";
    for (var k in vars || {}) s = s.split("{" + k + "}").join(vars[k]);
    return s;
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function norm(s) {
    return String(s || "").toLowerCase().replace(/đ/g, "d")
      .normalize("NFD").replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, " ").trim();
  }
  function km(n) {
    var p = n.toFixed(2).split(".");
    return p[0].replace(/\B(?=(\d{3})+(?!\d))/g, ".") + "," + p[1] + " KM";
  }
  function fmtDate(iso, withTime) {
    // built by hand: many phones/browsers have no Bosnian date format
    var months = {
      en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
      bs: ["jan", "feb", "mar", "apr", "maj", "jun", "jul", "aug", "sep", "okt", "nov", "dec"]
    }[state.lang];
    var p = {};
    try {
      new Intl.DateTimeFormat("en-GB", {
        day: "numeric", month: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit",
        hourCycle: "h23", timeZone: "Europe/Sarajevo"
      }).formatToParts(new Date(iso)).forEach(function (x) { p[x.type] = x.value; });
    } catch (e) { return iso.slice(0, 10); }
    p.day = String(+p.day);
    var day = state.lang === "bs" ? p.day + ". " + months[p.month - 1] + " " + p.year + "."
                                  : p.day + " " + months[p.month - 1] + " " + p.year;
    if (!withTime) return day;
    return day + (state.lang === "bs" ? " u " : ", ") + p.hour + ":" + p.minute;
  }

  function best(s) { return s.offers && s.offers.length ? s.offers[0] : null; }
  function onSale(s) { return (s.offers || []).some(function (o) { return o.on_sale; }); }
  function discount(o) { return o.regular > o.price ? Math.round((1 - o.price / o.regular) * 100) : 0; }
  function maxDiscount(s) { return Math.max.apply(null, [0].concat((s.offers || []).map(discount))); }
  function refPrice(s) { var b = best(s); return b ? b.price : (s.eu_bam || 0); }

  // price ranges in KM: [from, to)
  var RANGES = [[0, 100], [100, 150], [150, 250], [250, 400], [400, Infinity]];
  function rangeLabel(r) {
    if (r[0] === 0) return t("under", { n: r[1] }) + " KM";
    if (r[1] === Infinity) return r[0] + "+ KM";
    return r[0] + "–" + r[1] + " KM";
  }
  function inRange(s, i) { var p = refPrice(s); return p >= RANGES[i][0] && p < RANGES[i][1]; }

  function prepare() {
    data.sets.forEach(function (s, i) {
      s._i = i;
      s._hay = norm([s.name_en, s.name_bs, s.set, s.theme].join(" "));
      s._hayNum = String(s.set);
    });
  }

  function matches(s) {
    if (state.theme && s.theme !== state.theme) return false;
    if (state.saleOnly && !onSale(s)) return false;
    if (state.price >= 0 && !inRange(s, state.price)) return false;
    var q = norm(state.q);
    if (!q) return true;
    return q.split(" ").every(function (w) { return s._hay.indexOf(w) !== -1; });
  }

  function sorted(list) {
    var by = {
      top: function (a, b) { return (onSale(b) - onSale(a)) || refPrice(b) - refPrice(a); },
      cheap: function (a, b) { return (refPrice(a) || 1e9) - (refPrice(b) || 1e9); },
      dear: function (a, b) { return refPrice(b) - refPrice(a); }
    }[state.sort];
    return list.slice().sort(by);
  }

  function card(s) {
    var name = state.lang === "bs" ? s.name_bs : s.name_en;
    var other = state.lang === "bs" ? s.name_en : s.name_bs;
    var sale = onSale(s);
    var d = maxDiscount(s);
    var offers = s.offers || [];
    var h = '<article class="card' + (sale ? " on-sale" : "") + '">';
    h += '<div class="head"><div class="pic">';
    if (s.image) h += '<img src="' + esc(s.image) + '" alt="" loading="lazy" decoding="async" width="104" height="104">';
    if (sale && d) h += '<span class="badge">−' + d + "%</span>";
    h += '</div><div class="info"><h2 class="name">' + esc(name) + "</h2>";
    if (other && norm(other) !== norm(name)) h += '<p class="alt">' + esc(other) + "</p>";
    h += '<p class="meta"><span class="num">#' + esc(s.set) + "</span>";
    if (s.theme) h += "<span>" + esc(s.theme) + "</span>";
    if (s.pieces) h += "<span>" + s.pieces.toLocaleString("de-DE") + " " + t("pieces") + "</span>";
    if (s.stars) h += '<span class="stars" aria-label="' + s.stars + ' stars">' + "★★★★★".slice(0, s.stars) + "</span>";
    h += "</p>";
    if (s.note) h += '<p class="note">' + esc(s.note) + "</p>";
    h += '</div></div><div class="prices">';
    if (offers.length) {
      offers.forEach(function (o, i) {
        var isBest = i === 0 && offers.length > 1 && o.price < offers[1].price;
        var cls = "shop" + (isBest ? " best" : "") + (o.on_sale ? " sale" : "");
        h += '<a class="' + cls + '" href="' + esc(o.url) + '" target="_blank" rel="noopener">';
        h += '<span class="sname">' + esc(o.shop);
        if (o.on_sale) h += ' <span class="best-tag sale-tag">' + t("saleTag") + " −" + discount(o) + "%</span>";
        else if (isBest) h += ' <span class="best-tag">' + t("best") + "</span>";
        if (o.stale && o.seen) h += '<span class="stale">' + esc(t("stale", { d: fmtDate(o.seen) })) + "</span>";
        h += '</span><span class="amt">';
        if (o.on_sale) h += "<s>" + km(o.regular) + "</s>";
        h += "<b>" + km(o.price) + '</b></span><span class="go" aria-hidden="true">›</span></a>';
      });
    } else {
      h += '<div class="none">' + t("notLocal");
      if (s.eu_bam) h += "<br>" + t("euRef", { bam: km(s.eu_bam), eur: s.eu_eur.toFixed(2) });
      h += "</div>";
    }
    return h + "</div></article>";
  }

  function renderChips() {
    var counts = {};
    data.sets.forEach(function (s) { if (s.theme) counts[s.theme] = (counts[s.theme] || 0) + 1; });
    var themes = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a] || a.localeCompare(b); });
    var saleN = data.sets.filter(onSale).length;
    var h = '<button type="button" class="chip" data-theme="" aria-pressed="' + (!state.theme && !state.saleOnly) + '">' + t("all") + "</button>";
    if (saleN) h += '<button type="button" class="chip sale" data-sale="1" aria-pressed="' + state.saleOnly + '">' + t("onSale") + '<span class="n">' + saleN + "</span></button>";
    themes.forEach(function (th) {
      h += '<button type="button" class="chip" data-theme="' + esc(th) + '" aria-pressed="' + (state.theme === th) + '">' + esc(th) + '<span class="n">' + counts[th] + "</span></button>";
    });
    $("chips").innerHTML = h;

    var ph = '<span class="chips-label">' + t("price") + "</span>";
    ph += '<button type="button" class="chip" data-price="-1" aria-pressed="' + (state.price < 0) + '">' + t("anyPrice") + "</button>";
    RANGES.forEach(function (r, i) {
      var n = data.sets.filter(function (s) { return inRange(s, i); }).length;
      ph += '<button type="button" class="chip" data-price="' + i + '" aria-pressed="' + (state.price === i) + '">' +
        rangeLabel(r) + '<span class="n">' + n + "</span></button>";
    });
    $("priceChips").innerHTML = ph;
  }

  function renderBanner() {
    var n = data.sets.filter(onSale).length, b = $("saleBanner");
    b.hidden = !n;
    if (!n) return;
    var head = n === 1 ? t("bannerOne")
      : (state.lang === "bs" && n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14)) ? t("bannerFew", { n: n })
      : t("bannerMany", { n: n });
    b.innerHTML = esc(head) + "<small>" + esc(state.saleOnly ? t("bannerOff") : t("bannerSub")) + "</small>";
  }

  function renderList() {
    var list = sorted(data.sets.filter(matches));
    $("list").innerHTML = list.map(card).join("");
    $("empty").hidden = list.length > 0;
    $("count").textContent = t("showing", { n: list.length, t: data.sets.length });
    $("clearQ").hidden = !state.q;
  }

  function renderStatic() {
    document.documentElement.lang = state.lang;
    document.title = t("title");
    document.querySelectorAll("[data-t]").forEach(function (el) { el.textContent = t(el.getAttribute("data-t")); });
    $("q").placeholder = t("search");
    document.querySelectorAll(".lang button").forEach(function (b) {
      b.setAttribute("aria-pressed", b.getAttribute("data-lang") === state.lang);
    });
    $("checked").textContent = data.checked ? t("checked", { d: fmtDate(data.checked, true) }) : "";
  }

  function render() { renderStatic(); renderBanner(); renderChips(); renderList(); }

  // events
  document.querySelector(".lang").addEventListener("click", function (e) {
    var l = e.target.getAttribute("data-lang");
    if (!l) return;
    state.lang = l; localStorage.setItem("lang", l); render();
  });
  $("q").addEventListener("input", function (e) { state.q = e.target.value; renderList(); });
  $("clearQ").addEventListener("click", function () { state.q = ""; $("q").value = ""; renderList(); $("q").focus(); });
  $("sort").addEventListener("change", function (e) { state.sort = e.target.value; renderList(); });
  $("chips").addEventListener("click", function (e) {
    var c = e.target.closest(".chip");
    if (!c) return;
    if (c.hasAttribute("data-sale")) { state.saleOnly = !state.saleOnly; }
    else {
      var th = c.getAttribute("data-theme");
      state.theme = state.theme === th ? "" : th;
      if (!th) state.saleOnly = false;
    }
    renderBanner(); renderChips(); renderList();
  });
  $("priceChips").addEventListener("click", function (e) {
    var c = e.target.closest(".chip");
    if (!c) return;
    var i = +c.getAttribute("data-price");
    state.price = state.price === i ? -1 : i;
    renderChips(); renderList();
  });
  $("saleBanner").addEventListener("click", function () {
    state.saleOnly = !state.saleOnly;
    renderBanner(); renderChips(); renderList();
    $("list").scrollIntoView({ behavior: "smooth", block: "start" });
  });

  render();
  fetch("data.json", { cache: "no-cache" })
    .then(function (r) { return r.json(); })
    .then(function (d) { data = d; prepare(); render(); })
    .catch(function () { $("empty").hidden = false; });
})();
