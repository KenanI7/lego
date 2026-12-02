# LEGO wishlist

Live page: https://kenani7.github.io/lego/

## Add a set

Open `wishlist.json`, add a line, commit and push:

```json
{"link": "https://svijetkockica.ba/proizvod/....../", "note": ""},
```

- `link`: a Svijet Kockica or Dexy Co Kids product page. Instead of a link you can write `"set": "75375"`.
- `note` (optional): shown on the card, e.g. `"the big one"`.
- `stars` (optional, 1–5): shown on the card; sets with more stars come first when sorting by "My order".

To remove a set (because you got it), delete its line.

The page opens with sets on sale at the top, then the rest from most expensive to cheapest.

## How prices work

A GitHub Action (`.github/workflows/update.yml`) runs every morning and on every push.
`scripts/update.py` looks up each set at **both** shops by set number, saves current price,
regular price and whether it's on sale into `data.json`, downloads a small image for new sets
into `img/`, then publishes the site. English name, theme and the lego.com EU price come from
Brickset (only fetched once per set). `data.json` and `img/` are generated: don't edit them by hand.

Run it by hand: Actions tab → "Check prices and publish" → Run workflow.
Locally: `python3 scripts/update.py`.
