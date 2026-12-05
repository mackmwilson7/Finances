/* Categories + auto-categorization rules.
 * Every transaction gets a category. Categories live in groups:
 *   income | fixed | variable | savings | excluded
 * "excluded" = money moving between your own accounts or paying the card (the card's
 * purchases are counted individually, so the payment itself would double count).
 */
(function (root) {
  'use strict';

  const CATEGORIES = [
    // group, name, note
    ['income', 'Paycheck'],
    ['income', 'Dad'],
    ['income', 'Side Income'],
    ['income', 'Interest'],
    ['income', 'Other Income'],

    ['fixed', 'Rent'],
    ['fixed', 'Utilities'],
    ['fixed', 'Internet'],
    ['fixed', 'Phone'],
    ['car', 'Car Payment'],
    ['car', 'Car Insurance'],
    ['fixed', 'Subscriptions'],
    ['fixed', 'Gym / Health'],
    ['fixed', 'Student Loans'],

    ['variable', 'Groceries'],
    ['variable', 'Dining Out & Bars'],
    ['variable', 'Gas'],
    ['variable', 'Ubers / Rideshare'],
    ['variable', 'Parking & Car Misc'],
    ['variable', 'Clothing'],
    ['variable', 'Personal Care'],
    ['variable', 'Shopping & Amazon'],
    ['variable', 'Travel'],
    ['variable', 'Entertainment'],
    ['variable', 'Venmo / Splits'],
    ['variable', 'Misc / Other'],

    ['savings', 'Schwab (VTI)'],
    ['savings', 'Other Savings'],

    ['excluded', 'Transfer (own accounts)'],
    ['excluded', 'Credit Card Payment'],
    ['excluded', 'Car Fund Deposit'],
    ['excluded', 'Excluded / One-off'],
  ];
  const GROUP_OF = Object.fromEntries(CATEGORIES.map(([g, n]) => [n, g]));

  // Order matters — first match wins. Tested against the UPPER-CASED description.
  const RULES = [
    // ---- money moving between your own accounts / card payments ----
    [/CREDIT CARD PAYMENT/, 'Credit Card Payment'],
    [/OD ADVANCE TRANSFER|OVERDRAFT PROTECTION/, 'Transfer (own accounts)'],
    [/(FUNDS TRANSFER|INTERNET WITHDRAWAL|INTERNET DEPOSIT).*MACKENZIE WILSON/, 'Transfer (own accounts)'],

    // ---- income ----
    [/PAYROLL|TRINET/, 'Paycheck'],
    [/FUNDS TRANSFER CR.*JONATHAN WILSON/, 'Dad'],
    [/FUNDS TRANSFER DB.*JONATHAN WILSON/, 'Misc / Other'],
    [/DEPOP.*(ACH DEP|DEPOP \|)|ACH DEP.*DEPOP|POSHMARK|MERCARI|EBAY.*PAYOUT/, 'Side Income'],
    [/INTEREST PAID/, 'Interest'],

    // ---- fixed ----
    [/INNAGO/, 'Rent'],
    [/JPMORGAN CHASE|CHASE AUTO/, 'Car Payment'],
    [/USAA P&C|USAA INSURANCE PAYMENT|GEICO|PROGRESSIVE/, 'Car Insurance'],
    [/EVERSOURCE|NATIONAL GRID|NATIONALGRID|BOSTON WATER/, 'Utilities'],
    [/XFINITY|COMCAST|VERIZON FIOS|RCN|ASTOUND|STARRY/, 'Internet'],
    [/T-MOBILE|AT&T|VERIZON WIRELESS|MINT MOBILE|VISIBLE/, 'Phone'],
    [/PLANET FITNESS|MINDBODY|CLASSPASS|SOLIDCORE|BARRY/, 'Gym / Health'],
    [/NUULY|ANTHROPIC|OPENAI|CHATGPT|ADOBE|PDF ?SIMPLI|ROCKET MONEY|UBER \*ONE|SPOTIFY|NETFLIX|HULU|DISNEY|MAX\.COM|HBO|APPLE\.COM|PEACOCK|PARAMOUNT|YOUTUBE|AMAZON PRIME|PRIME VIDEO|AMAZON GROCERY SUBSCRI|AUDIBLE|ICLOUD/, 'Subscriptions'],

    // ---- savings / investing ----
    [/SCHWAB/, 'Schwab (VTI)'],

    // ---- P2P ----
    [/VENMO/, 'Venmo / Splits'],
    [/ZELLE/, 'Venmo / Splits'],

    // ---- variable ----
    [/UBER \*EATS|DOORDASH|GRUBHUB|CAVIAR/, 'Dining Out & Bars'],
    [/UBER|LYFT/, 'Ubers / Rideshare'],
    [/EXXON|SHELL|NOURIA|SUNOCO|MOBIL|CITGO|GULF OIL|GULF |SPEEDWAY|BLUE HILL EXPRESS|COSTCO GAS|BP#|MARATHON/, 'Gas'],
    [/SPOTHERO|PSPT|PARKING|PRKG|PROPARK|PARKMOBILE|LAZ PARK|RMV|E-ZPASS|EZPASS|CAR WASH|JIFFY|AUTOZONE/, 'Parking & Car Misc'],
    [/AMERICAN AIR|DELTA|JETBLUE|UNITED AIR|SOUTHWEST|SPIRIT AIR|HILTON|MARRIOTT|HYATT|AIRBNB|EXPEDIA|SEASTREAK|CATALINA EXPRESS|HUDSON ST|BOS HUDSON|TAP TRANSIT|AMTRAK|MBTA/, 'Travel'],
    [/TRADER JOE|WHOLE FOODS|STAR MARKET|STOP & SHOP|SHAWS|MARKET BASKET|WEGMANS|ALDI|VONS|FOODIES|SYMPHONY MARKET|INSTACART|AMAZON TIPS/, 'Groceries'],
    [/CVS|WALGREENS|LUSH|NAIL|SALON|SEPHORA|ULTA|BARBER|SPA\b|DRYBAR|BENEFIT/, 'Personal Care'],
    [/DSW|URBAN OUTFITTERS|SKIMS|VICTORIA'?S SECRET|QUINCE|SAVERS|GOODWILL|DEPOP|ZARA|ALO YOGA|LULULEMON|ABERCROMBIE|AERIE|AMERICAN EAGLE|AVALON SURF|NORDSTROM|MADEWELL|J ?CREW|ARITZIA|REVOLVE|H&M|DICKS SPORTING|NIKE|ADIDAS|OLD NAVY|GAP /, 'Clothing'],
    [/AMAZON|AMZN|TARGET|IKEA|ETSY|PHOTO PRINTS|HOMEGOODS|TJ ?MAXX|MARSHALLS|WAYFAIR|CATALINA BLUE|WALMART|BED BATH/, 'Shopping & Amazon'],
    [/ALAMO DRAFTHOUSE|AMC |REGAL|TICKETMASTER|STUBHUB|SEATGEEK|SF NEW ENGLAND|SIX FLAGS|MACKS APPLES|IKON|OUTSIDE LIFE|EPIC PASS|MUSEUM|BOWL/, 'Entertainment'],
    [/TST\*|TST \*|SQ \*|DUNKIN|STARBUCKS|CHIPOTLE|CAVA|SWEETGREEN|BLANK STREET|COFFEE|CAFE|TAVERN|BREW|GRILL|PUB\b|BAR\b|BAR & |PIZZA|TACO|RAMEN|SUSHI|BURGER|IN-N-OUT|MCDONALD|WINE|SPIRITS|PACKAGE STORE|LIQUOR|SISSY K|BELL IN HAND|KRASI|ZEBULON|EREWHON|BESTEAS|DALIA|KAIA|CAPO|FAT BABY|JP LICKS|CREAMERY|7-ELEVEN|SALONIKI|NED DEVINE|CLOCK TAVERN|BLACK ROSE|NITRO BAR|BLUEWATER|RESTAURANT|KITCHEN|DINER|BAKERY|DONUT|BAGEL/, 'Dining Out & Bars'],
  ];

  // Zelle / P2P amounts at or above this are probably not a dinner split (deposits, sublets, etc.)
  const LARGE_P2P = 1000;

  function categorize(tx, userRules) {
    const d = (tx.description || '').toUpperCase();
    // user rules (learned from your edits) win
    if (userRules) {
      for (const r of userRules) {
        if (r.match && d.includes(r.match.toUpperCase())) return r.category;
      }
    }
    for (const [re, cat] of RULES) {
      if (re.test(d)) {
        if (cat === 'Venmo / Splits' && /ZELLE/.test(d) && Math.abs(tx.amount) >= LARGE_P2P) return 'Excluded / One-off';
        if (cat === 'Dad' && tx.amount >= LARGE_P2P) return 'Car Fund Deposit';
        // card refunds / credits keep their merchant category (they reduce spend)
        return cat;
      }
    }
    if (tx.amount > 0) return 'Other Income';
    return 'Misc / Other';
  }

  // A short merchant "key" used when you re-categorize something, so similar txns follow.
  // Returns a substring of the description (so it can be matched later), or null when the
  // description is too generic to learn from (Venmo, Zelle, transfers).
  function merchantKey(desc) {
    const parts = (desc || '').split('|').map((x) => x.trim());
    let s = parts[0];
    if (/VENMO|ZELLE|FUNDS TRANSFER|CREDIT CARD PAYMENT|OD ADVANCE/i.test(desc || '')) return null;
    if (/^(ACH (WITHDRAWAL|DEP)|RECURRING DEB CARD|POS DEBIT|USAA (DEBIT|CREDIT))/i.test(s)) s = parts[1] || s;
    s = s.replace(/\*\s*[A-Za-z0-9]*\d[A-Za-z0-9]*.*$/, '').replace(/[*#]?[A-Za-z0-9]*\d{3,}.*$/, '').replace(/\s+[A-Z]{2}$/, '').trim();
    return s.length >= 3 ? s.slice(0, 28).trim() : null;
  }

  const api = { CATEGORIES, GROUP_OF, RULES, categorize, merchantKey };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Categorizer = api;
})(typeof window !== 'undefined' ? window : globalThis);
