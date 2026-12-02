# Real-world data check

> Written on 2026-11-12, before the board became a world map. Sections are now ordered geographically, not by price, so the note on Australia's section rank no longer applies; the city price recommendations still do (README to-do #4).

Checked against `data/sections.json` (9 sections, 72 cities). Recommendations only: nothing in `data/` was changed.

Checked: 2026-11-12. All "last update" dates below are the dates shown on the source pages.

## Method and how far to trust it

- **Main source: Numbeo** city pages, "price to buy an apartment, city centre" (crowd-sourced; shown by Numbeo in USD per square foot, which I multiplied by 10.764 to get USD per m²). It is the only source with the same measure for almost all 72 cities. It is also weak: small samples, wide ranges, some pages stale (marked "STALE" below), and a few readings that are plainly odd (marked "ODD").
- **Second sources where I found one**: Zoopla/Hometrack UK city average prices (Jul 2026), Cotality Australian median dwelling values (Aug and Oct 2026), FipeZAP Brazil price per m² (Jul 2026), RBC/business-magazine Russian new-build prices per m² (Jan 2026), Japan public land prices (2026, via an aggregator).
- **Exchange rates are my assumptions, not looked up**: 1 GBP = 1.30 USD, 1 EUR = 1.15 USD, 1 USD = 7.1 CNY, 150 JPY, 80 RUB, 5.4 BRL; AUD treated as about 0.66 USD. These only matter for Shanghai, Edinburgh, London, Stuttgart, Canberra, Nagoya, Yokohama, Vladivostok, Sao Paulo and Rio. Rankings that depend on them are flagged.
- The game prices are "loosely based" on land value, so I checked rank order, not proportionality. Proportions do not match anyway (see "Scale" note at the end).
- Numbeo URL pattern: `https://www.numbeo.com/cost-of-living/in/<City>` (slug used is in each link). Sources were paraphrased; figures are quoted as numbers only.
- Verdict key: OK (rank consistent), CHANGE (rank contradicted by the evidence), UNVERIFIED (no usable figure), WEAK (evidence thin or disagreeing).

Numbeo city-centre USD per m² = Numbeo figure per sq ft x 10.764.

---

## Africa (game order: Addis Ababa, Accra, Lagos, Nairobi, Casablanca, Cairo, Johannesburg, Cape Town)

Real data is the weakest here. Overall confidence: **low**.

| City | Game | Real figure (city centre, USD/m²) | Source | Verdict |
|---|---|---|---|---|
| Addis Ababa | 60 | about 1,955 (USD 181.61/sq ft); updated 6 Nov 2026 | [Numbeo](https://www.numbeo.com/cost-of-living/in/Addis-Ababa) | CHANGE: not the cheapest; roughly level with Cape Town on this measure. Low confidence. |
| Accra | 70 | about 938 (USD 87.15/sq ft), but the page shows outside-centre at about 26,100/m², so the pair is ODD; no date shown | [Numbeo](https://www.numbeo.com/cost-of-living/in/Accra) | UNVERIFIED (page looks like a data error) |
| Lagos | 90 | about 3,219 (USD 299.02/sq ft); updated 6 Nov 2026 | [Numbeo](https://www.numbeo.com/cost-of-living/in/Lagos) | CHANGE: highest of the eight here. Numbeo's own price-to-income ratio for Lagos is extreme (about 102), so treat with caution. |
| Nairobi | 100 | about 1,212 (USD 112.56/sq ft); updated 6 Nov 2026 | [Numbeo](https://www.numbeo.com/cost-of-living/in/Nairobi) | WEAK: lower than the game implies |
| Casablanca | 110 | about 2,073 (USD 192.60/sq ft); updated Jul 2024 | [Numbeo](https://www.numbeo.com/cost-of-living/in/Casablanca) | OK-ish (upper half) |
| Cairo | 120 | about 588 (USD 54.67/sq ft); no date shown | [Numbeo](https://www.numbeo.com/cost-of-living/in/Cairo-Egypt) | CHANGE: cheapest on this measure (the Egyptian pound has fallen, which drags USD prices down) |
| Johannesburg | 140 | about 919 (USD 85.42/sq ft); no date shown | [Numbeo](https://www.numbeo.com/cost-of-living/in/Johannesburg) | CHANGE: second cheapest on this measure. Numbeo's price-to-income for it is also the lowest of the group's South African cities. |
| Cape Town | 180 | about 1,954 (USD 181.53/sq ft); no date shown | [Numbeo](https://www.numbeo.com/cost-of-living/in/Cape-Town) | OK (top half; consistent with Cape Town being the dearest South African city) |

Numbeo order, cheapest first: Cairo, Johannesburg, (Accra, unreliable), Nairobi, Cape Town, Addis Ababa, Casablanca, Lagos. The game order is almost the reverse for Cairo and Johannesburg. I found no second source for any African city.

## Russia (game order: Novosibirsk, Nizhny Novgorod, Yekaterinburg, Vladivostok, Kazan, Sochi, Saint Petersburg, Moscow)

Overall confidence: **medium** (two kinds of source, mostly agree).

| City | Game | Real figure | Source | Verdict |
|---|---|---|---|---|
| Novosibirsk | 80 | about 2,503 USD/m² (USD 232.57/sq ft); updated 23 Aug 2026 | [Numbeo](https://www.numbeo.com/cost-of-living/in/Novosibirsk) | OK |
| Nizhny Novgorod | 80 | New builds, Jan 2026: about 215,100 RUB/m² (about 2,700 USD at 80 RUB) | [Business Magazine, 24 Feb 2026](https://eng.business-magazine.online/fn_1807950.html). No Numbeo page found. | WEAK: above Yekaterinburg (about 180,900 RUB/m²) on this source, so it should not sit below it. Different measure from Numbeo, so low confidence. |
| Yekaterinburg | 90 | about 2,490 USD/m² (USD 231.36/sq ft); updated 2 Oct 2026. New builds Jan 2026: about 180,900 RUB/m² | [Numbeo](https://www.numbeo.com/cost-of-living/in/Yekaterinburg), same article as above | OK |
| Vladivostok | 90 | about 263,000 RUB/m² (24,464 RUB/sq ft); updated 25 Jul 2026. At my assumed 80 RUB/USD, about 3,300 USD/m² | [Numbeo](https://www.numbeo.com/cost-of-living/in/Vladivostok) | WEAK: Numbeo puts it above Novosibirsk and Yekaterinburg and near Kazan, but the result depends on my exchange rate |
| Kazan | 100 | about 3,877 USD/m² (USD 360.22/sq ft); updated 19 Aug 2026. New builds Jan 2026: about 280,600 RUB/m² | [Numbeo](https://www.numbeo.com/cost-of-living/in/Kazan), same article | OK |
| Sochi | 130 | about 1,543 USD/m² (USD 143.36/sq ft); updated 24 Oct 2026; Numbeo flags it as estimated from few contributors | [Numbeo](https://www.numbeo.com/cost-of-living/in/Sochi-Russia) | WEAK: Numbeo has it the cheapest, which contradicts Sochi's resort reputation; I found no second source. No change recommended. |
| Saint Petersburg | 150 | about 4,556 USD/m² (USD 423.31/sq ft); updated 19 Oct 2026. New builds Jan 2026: about 357,800 RUB/m² | [Numbeo](https://www.numbeo.com/cost-of-living/in/Saint-Petersburg), same article | OK |
| Moscow | 220 | about 9,575 USD/m² (USD 889.58/sq ft); updated 10 Nov 2026. New builds Jan 2026: about 828,200 RUB/m² | [Numbeo](https://www.numbeo.com/cost-of-living/in/Moscow), same article | OK (top, by a wide margin) |

Sensible picks: yes. Nizhny Novgorod and Sochi are the two least certain places in the order.

## South America (game order: Caracas, Medellin, Lima, Bogota, Santiago, Buenos Aires, Rio de Janeiro, Sao Paulo)

Overall confidence: **low to medium**; the Colombian and Brazilian entries disagree with the game.

| City | Game | Real figure | Source | Verdict |
|---|---|---|---|---|
| Caracas | 70 | about 1,472 USD/m² (USD 136.75/sq ft); updated 6 Nov 2026 | [Numbeo](https://www.numbeo.com/cost-of-living/in/Caracas) | OK (cheapest) |
| Medellin | 90 | about 4,002 USD/m² (USD 371.82/sq ft); updated 10 Nov 2026 | [Numbeo](https://www.numbeo.com/cost-of-living/in/Medellin?displayCurrency=USD) | CHANGE: highest in the section on this measure (expat-heavy centre; Numbeo's price-to-income is also high at about 23). Medium-low confidence. |
| Lima | 100 | about 2,461 USD/m² (USD 228.63/sq ft); updated 6 Nov 2026 | [Numbeo](https://www.numbeo.com/cost-of-living/in/Lima?displayCurrency=USD) | OK |
| Bogota | 110 | about 2,824 USD/m² (USD 262.40/sq ft); updated 10 Nov 2026 | [Numbeo](https://www.numbeo.com/cost-of-living/in/Bogota?displayCurrency=USD) | OK |
| Santiago | 120 | about 2,627 USD/m² (USD 244.05/sq ft); updated Apr 2025 (STALE). Outside-centre reads higher than centre, which is ODD. | [Numbeo](https://www.numbeo.com/cost-of-living/in/Santiago?displayCurrency=USD) | OK (middle of the pack) |
| Buenos Aires | 140 | about 2,734 USD/m² (USD 254.02/sq ft); updated 10 Nov 2026 | [Numbeo](https://www.numbeo.com/cost-of-living/in/Buenos-Aires?displayCurrency=USD) | WEAK: about level with Bogota and Santiago |
| Rio de Janeiro | 150 | FipeZAP Jul 2026: about 11,131 BRL/m² (about 2,060 USD at 5.4 BRL). Numbeo page not usable. | [Forbes Brasil, Aug 2026](https://forbes.com.br/forbes-money/forbes-real-estate/2026/08/sao-paulo-metro-quadrado-fipezap/) | WEAK: lower than Lima/Santiago/Bogota/Buenos Aires in USD; depends on exchange rate |
| Sao Paulo | 200 | FipeZAP Jul 2026: about 12,099 BRL/m² (the article's own ranking table shows 12,509, so it disagrees with itself) (about 2,240 USD). Numbeo: stale June 2021 page, ignore. | same Forbes Brasil article | OK vs Rio (Sao Paulo above Rio holds); WEAK vs the rest, where it would be mid-table in USD terms |

Real order (USD/m², weak): Caracas, Rio, Sao Paulo, Lima, Santiago, Buenos Aires, Bogota, Medellin. The game's order tracks city size and prestige more than property price. Brazil's two cities and Medellin are the ones to look at.

## Japan (game order: Sapporo, Fukuoka, Kobe, Nagoya, Kyoto, Yokohama, Osaka, Tokyo)

Overall confidence: **low to medium**. Numbeo's Japanese pages are thin and noisy; the land-price source was an aggregator and does not say whether its figures are residential. I checked the MLIT release (Japan's ministry) but it gives only percentage changes, not yen per m².

| City | Game | Numbeo city centre (USD/m²) | Public land price 2026, yen per m² (average for the city) | Verdict |
|---|---|---|---|---|
| Sapporo | 90 | about 2,216 (USD 205.88/sq ft); 2 Oct 2026 | about 234,000 | OK (cheapest on both) |
| Fukuoka | 110 | about 4,570 (USD 424.55/sq ft); 8 Nov 2026 | about 663,000 | CHANGE (moderate): third on land price and second-highest of the cluster on Numbeo; game has it second cheapest |
| Kobe | 120 | about 4,329 (USD 402.19/sq ft); 2 Oct 2026 | about 278,000 | CHANGE (moderate): second cheapest on land price. Swap with Fukuoka. |
| Nagoya | 130 | about 3,660 (51,027 JPY/sq ft; 31 Oct 2026; at 150 JPY/USD) | about 581,000 | WEAK |
| Kyoto | 140 | about 4,205 (USD 390.68/sq ft); 8 Nov 2026 | about 592,000 | OK |
| Yokohama | 150 | about 6,110 (85,145 JPY/sq ft; 8 Nov 2026; at 150 JPY/USD) | about 420,000 | WEAK: sources disagree (high on Numbeo, below Nagoya and Kyoto on land price) |
| Osaka | 160 | about 4,271 (USD 396.75/sq ft); Apr 2025 (STALE) | about 1,183,000 | OK (clear second on land price) |
| Tokyo | 220 | about 10,938 (USD 1,016.16/sq ft); 11 Nov 2026 | about 4,331,000 (listed as Shinjuku-ku, so likely a central-ward point rather than a 23-ward average) | OK (top on both) |

Sources: Numbeo pages at `https://www.numbeo.com/cost-of-living/in/<City>` (Tokyo, Osaka, Kyoto, Kobe, Fukuoka, Sapporo via `?displayCurrency=USD`; [Nagoya](https://www.numbeo.com/cost-of-living/in/Nagoya), [Yokohama](https://www.numbeo.com/cost-of-living/in/Yokohama) in yen); land prices from [tochidai.info prefectural-capital ranking](https://tochidai.info/public-price_prefectural-capital_ranking/) (2026 public land prices); trend context from [MLIT land price release](https://www.mlit.go.jp/totikensangyo/content/001985434.pdf).

Order that both sources roughly support: Sapporo lowest, Tokyo highest, Osaka second. The middle (Fukuoka, Kobe, Nagoya, Kyoto, Yokohama) is a cluster the data cannot rank with confidence; only Kobe being cheaper than Fukuoka shows up on land price.

## Australia (game order: Newcastle, Adelaide, Gold Coast, Canberra, Perth, Brisbane, Melbourne, Sydney)

Overall confidence: **medium-high** for the Melbourne finding (two independent sources agree); **low** for Newcastle.

Median dwelling values are per dwelling (not per m²); Numbeo is per m² for city-centre apartments. Both are shown.

| City | Game | Median dwelling value (Cotality, Oct 2026; Aug 2026 in brackets) | Numbeo centre USD/m² | Verdict |
|---|---|---|---|---|
| Newcastle | 90 | not in the source | about 13,331 (USD 1,238.48/sq ft, range USD 485 to 2,585; 2 Oct 2026): ODD, unusable | UNVERIFIED |
| Adelaide | 110 | AUD 916,860 (937,207) | about 9,875 (USD 917.38/sq ft; 12 Nov 2026) | WEAK: priced above Melbourne on both measures |
| Gold Coast | 120 | not in Cotality sources. Ray White/Neoval, Sep 2025: units about AUD 956,000 (Sydney units AUD 927,000); houses about AUD 1.32m (Sydney AUD 1.69m) | about 8,585 (797.57/sq ft, currency unlabeled; Apr 2025, STALE) | CHANGE (moderate): at least mid-table, not third cheapest |
| Canberra | 130 | AUD 844,400 (864,998) | about AUD 16,000/m² (AUD 1,492/sq ft; 11 Nov 2026) | OK-ish (second cheapest of Cotality six) |
| Perth | 140 | AUD 942,018 (999,987) | about 6,559 if "$" is USD (609.36/sq ft; undated, currency unclear) | WEAK |
| Brisbane | 150 | AUD 1,018,401 (1,080,142) | about 9,584 (USD 890.38/sq ft; 1 Nov 2026) | OK |
| Melbourne | 180 | AUD 773,027 (786,718): the lowest of the six | about 8,022 (USD 745.24/sq ft; 12 Nov 2026): below Brisbane, Adelaide, Sydney | CHANGE (moderate-high): cheapest of the major capitals on both measures |
| Sydney | 220 | AUD 1,178,959 (1,222,718): highest | about 13,189 (USD 1,225.33/sq ft; 11 Nov 2026) | OK (top) |

Sources: [PropertyUpdate quoting Cotality, 4 Nov 2026](https://propertyupdate.com.au/the-latest-median-property-prices-in-australias-major-cities/); [Cotality HVI, Aug 2026 report](https://discover.cotality.com/hubfs/Article-Reports/COTALITY%20HVI%20SEP%202026%20FINAL%20(1).pdf) (its filename says September; data as at 31 Aug 2026); [The Nightly on Ray White figures, 27 Oct 2025](https://thenightly.com.au/lifestyle/property/gold-coast-overtakes-sydney-as-australias-most-expensive-city-apartment-market-amid-queensland-property-boom-c-20480711); Numbeo pages for [Sydney](https://www.numbeo.com/cost-of-living/in/Sydney?displayCurrency=USD), [Melbourne](https://www.numbeo.com/cost-of-living/in/Melbourne?displayCurrency=USD), [Brisbane](https://www.numbeo.com/cost-of-living/in/Brisbane?displayCurrency=USD), [Perth](https://www.numbeo.com/cost-of-living/in/Perth?displayCurrency=USD), [Canberra](https://www.numbeo.com/cost-of-living/in/Canberra), [Gold Coast](https://www.numbeo.com/cost-of-living/in/Gold-Coast?displayCurrency=USD), [Adelaide](https://www.numbeo.com/cost-of-living/in/Adelaide?displayCurrency=USD), [Newcastle](https://www.numbeo.com/cost-of-living/in/Newcastle?displayCurrency=USD).

Cotality order, cheapest first: Melbourne, Canberra, Adelaide, Perth, Brisbane, Sydney. The game has Melbourne second most expensive. Cotality figures here are "all dwellings" (houses and units together), and Melbourne's gap is mostly a units-heavy mix; Melbourne houses are still the cheapest of the six on the Oct 2026 table (AUD 906,067 vs Adelaide 977,551, Perth 982,146, Canberra 983,965).

## UK (game order: Liverpool, Leeds, Glasgow, Birmingham, Bristol, Manchester, Edinburgh, London)

Overall confidence: **medium** (two sources, mostly agree).

Hometrack/Zoopla average whole-city prices are per home, not per m².

| City | Game | Average price (Hometrack, Jul 2026) | Numbeo centre USD/m² (GBP/m² in brackets where shown) | Verdict |
|---|---|---|---|---|
| Liverpool | 120 | GBP 171,000 | about 3,874 (USD 359.88/sq ft; 18 Jul 2026) | OK |
| Leeds | 140 | GBP 217,000 | about 3,865 (USD 359.08/sq ft; 19 Jun 2026) | OK |
| Glasgow | 200 | GBP 164,700: lowest of the eight | about 4,181 (USD 388.41/sq ft; 24 Aug 2026) | CHANGE (moderate): looks too high; cheapest on Hometrack, about level with Liverpool/Leeds on Numbeo |
| Birmingham | 220 | GBP 217,100 | about 5,533 (USD 514.04/sq ft; 12 Aug 2026) | OK |
| Bristol | 240 | GBP 341,200 | about 6,816 (USD 633.26/sq ft; 2 Oct 2026) | CHANGE: above Edinburgh and Manchester on both |
| Manchester | 260 | GBP 239,900 | about 4,633 (USD 430.41/sq ft; 20 Oct 2026) | WEAK: Hometrack puts it above Birmingham, Numbeo below it; either way it is not above Bristol |
| Edinburgh | 300 | GBP 284,700 | about 6,328 (GBP 452.24/sq ft; 10 Nov 2026) | CHANGE (low-moderate): below Bristol on both sources |
| London | 580 | GBP 527,100 | about 16,810 (GBP 1,201.30/sq ft; 12 Nov 2026) | OK (top by far) |

Sources: [Hometrack 65-city summary, Jul 2026 data](https://www.hometrack.com/wp-content/uploads/2026/08/UK-house-price-index-65-city-summary-Jun26.pdf); Numbeo pages for [London](https://www.numbeo.com/cost-of-living/in/London), [Edinburgh](https://www.numbeo.com/cost-of-living/in/Edinburgh), [Manchester](https://www.numbeo.com/cost-of-living/in/Manchester?displayCurrency=USD), [Bristol](https://www.numbeo.com/cost-of-living/in/Bristol?displayCurrency=USD), [Birmingham](https://www.numbeo.com/cost-of-living/in/Birmingham?displayCurrency=USD), [Glasgow](https://www.numbeo.com/cost-of-living/in/Glasgow?displayCurrency=USD), [Leeds](https://www.numbeo.com/cost-of-living/in/Leeds?displayCurrency=USD), [Liverpool](https://www.numbeo.com/cost-of-living/in/Liverpool?displayCurrency=USD).

Hometrack order: Glasgow, Liverpool, Leeds, Birmingham, Manchester, Edinburgh, Bristol, London. Sensible picks: yes; no Cardiff or Belfast, fine.

## Germany (game order: Leipzig, Cologne, Dusseldorf, Hamburg, Stuttgart, Berlin, Frankfurt, Munich)

Overall confidence: **low to medium**. Numbeo only; Frankfurt and Stuttgart pages are stale. I did not find a second German source in time.

| City | Game | Numbeo centre (USD/m²) | Verdict |
|---|---|---|---|
| Leipzig | 110 | about 5,214 (USD 484.39/sq ft; 11 Aug 2026) | OK (cheapest with usable data) |
| Cologne | 150 | about 8,031 (USD 746.08/sq ft; 25 Aug 2026). An earlier fetch of the euro page showed about EUR 6,060/m² (Nov 2025). | WEAK: about level with Berlin |
| Dusseldorf | 220 | about 9,387 (USD 872.09/sq ft; 16 Aug 2026) | OK |
| Hamburg | 240 | about 9,470 (USD 879.76/sq ft; 8 Nov 2026) | OK |
| Stuttgart | 260 | EUR 6,182/m² (about 7,100 USD); Apr 2025 (STALE) | WEAK: on this source it sits below Cologne and Berlin, but the game has it above Berlin's neighbours Cologne and Dusseldorf. Low confidence. |
| Berlin | 300 | about 8,362 (USD 776.83/sq ft; 12 Nov 2026) | WEAK: about level with Cologne, below Hamburg and Dusseldorf |
| Frankfurt | 320 | about 6,481 (USD 602.08/sq ft); Oct 2017 (STALE, not usable) | UNVERIFIED |
| Munich | 540 | about 12,827 (USD 1,191.64/sq ft; 8 Nov 2026) | OK (top by far) |

Sources: Numbeo pages for [Munich](https://www.numbeo.com/cost-of-living/in/Munich?displayCurrency=USD), [Frankfurt](https://www.numbeo.com/cost-of-living/in/Frankfurt?displayCurrency=USD), [Berlin](https://www.numbeo.com/cost-of-living/in/Berlin?displayCurrency=USD), [Stuttgart](https://www.numbeo.com/cost-of-living/in/Stuttgart), [Hamburg](https://www.numbeo.com/cost-of-living/in/Hamburg?displayCurrency=USD), [Dusseldorf](https://www.numbeo.com/cost-of-living/in/Dusseldorf?displayCurrency=USD), [Cologne](https://www.numbeo.com/cost-of-living/in/Cologne?displayCurrency=USD), [Leipzig](https://www.numbeo.com/cost-of-living/in/Leipzig?displayCurrency=USD). Numbeo's price-to-income ranking page (also checked) agrees on the extremes: Munich highest (13.1), Hamburg 10.2, Berlin 9.9, Dusseldorf 9.0, Cologne 8.8, Frankfurt 7.5, Stuttgart 6.8, Leipzig 5.8 ([page](https://www.numbeo.com/property-investment/rankings_current.jsp)). That ratio would put Stuttgart and Frankfurt below Cologne, Dusseldorf and Berlin, which weakly contradicts the game's order of Stuttgart, Berlin, Frankfurt.

## USA (game order: Houston, Seattle, Chicago, Miami, Washington DC, Los Angeles, San Francisco, New York)

Overall confidence: **medium** for the Chicago/Seattle finding; the New York and San Francisco pages are stale.

| City | Game | Numbeo centre (USD/m²) | Verdict |
|---|---|---|---|
| Houston | 140 | about 2,636 (USD 244.89/sq ft; 11 Nov 2026) | OK (cheapest) |
| Seattle | 280 | about 7,588 (USD 704.97/sq ft; 12 Nov 2026) | CHANGE: about level with Miami, DC and Los Angeles; far above Chicago |
| Chicago | 300 | about 3,453 (USD 320.76/sq ft; Jun 2025, aging) | CHANGE: second cheapest. Numbeo price-to-income also puts Chicago (3.7) well below Seattle (5.1). |
| Miami | 440 | about 7,566 (USD 702.88/sq ft; 8 Nov 2026) | OK |
| Washington DC | 480 | about 7,781 (USD 722.92/sq ft; 11 Nov 2026) | OK (cluster of Miami/DC/LA/Seattle is within about 8%, so internal order is noise) |
| Los Angeles | 520 | about 7,185 (USD 667.51/sq ft; 8 Nov 2026) | OK (see cluster note) |
| San Francisco | 560 | about 12,671 (USD 1,177.14/sq ft); Oct 2019 (STALE) | OK in rank (second highest), figure unreliable |
| New York | 600 | about 15,133 (USD 1,405.93/sq ft); May 2023 (STALE) | OK (top) |

Sources: Numbeo pages for [Houston](https://www.numbeo.com/cost-of-living/in/Houston?displayCurrency=USD), [Seattle](https://www.numbeo.com/cost-of-living/in/Seattle), [Chicago](https://www.numbeo.com/cost-of-living/in/Chicago?displayCurrency=USD), [Miami](https://www.numbeo.com/cost-of-living/in/Miami?displayCurrency=USD), [Washington](https://www.numbeo.com/cost-of-living/in/Washington), [Los Angeles](https://www.numbeo.com/cost-of-living/in/Los-Angeles?displayCurrency=USD), [San Francisco](https://www.numbeo.com/cost-of-living/in/San-Francisco), [New York](https://www.numbeo.com/cost-of-living/in/New-York). Price-to-income from the [Numbeo ranking page](https://www.numbeo.com/property-investment/rankings_current.jsp). I tried to get Zillow/Redfin metro figures as a second source but could not retrieve a usable table.

Sensible picks: yes, though Boston (a top-five price-to-income city in the Numbeo table) is not included; not a problem for the game.

## China (game order: Chongqing, Chengdu, Hangzhou, Guangzhou, Shenzhen, Beijing, Shanghai, Hong Kong)

Overall confidence: **medium** for the bottom and top; **low** for the Shenzhen/Beijing/Shanghai order.

| City | Game | Numbeo centre (USD/m²) | Verdict |
|---|---|---|---|
| Chongqing | 150 | about 2,703 (USD 251.10/sq ft; 3 Aug 2026) | OK |
| Chengdu | 260 | about 3,497 (USD 324.90/sq ft; 26 Oct 2026) | OK |
| Hangzhou | 300 | about 7,539 (USD 700.39/sq ft; 26 Oct 2026) | OK |
| Guangzhou | 460 | about 8,672 (USD 805.67/sq ft; 14 Sep 2026) | OK |
| Shenzhen | 540 | about 13,729 (USD 1,275.51/sq ft; 15 Oct 2026) | WEAK: highest of the mainland cities on Numbeo; game has it below Beijing and Shanghai |
| Beijing | 560 | about 12,024 (USD 1,117.07/sq ft; 10 Nov 2026) | WEAK: lowest of the three on Numbeo |
| Shanghai | 580 | about 12,693 (8,373 CNY/sq ft at 7.1 CNY/USD; 10 Nov 2026) | OK/WEAK: between Beijing and Shenzhen |
| Hong Kong | 600 | about 28,930 (USD 2,687.71/sq ft; 8 Nov 2026) | OK (top by a very wide margin) |

Sources: Numbeo pages for [Beijing](https://www.numbeo.com/cost-of-living/in/Beijing?displayCurrency=USD), [Shanghai](https://www.numbeo.com/cost-of-living/in/Shanghai), [Shenzhen](https://www.numbeo.com/cost-of-living/in/Shenzhen?displayCurrency=USD), [Guangzhou](https://www.numbeo.com/cost-of-living/in/Guangzhou?displayCurrency=USD), [Hangzhou](https://www.numbeo.com/cost-of-living/in/Hangzhou?displayCurrency=USD), [Chengdu](https://www.numbeo.com/cost-of-living/in/Chengdu?displayCurrency=USD), [Chongqing](https://www.numbeo.com/cost-of-living/in/Chongqing?displayCurrency=USD), [Hong Kong](https://www.numbeo.com/cost-of-living/in/Hong-Kong?displayCurrency=USD). Numbeo's price-to-income (Shanghai 29.2, Beijing 27.9, Shenzhen 25.6, Hangzhou 21.2, Guangzhou 20.1, Chengdu 9.7, Chongqing 8.4) supports the game's Shanghai/Beijing/Shenzhen order, so the two Numbeo measures disagree. I found no national statistics (NBS 70-city index) table with absolute prices, so I would not reorder these three.

Odd inclusion: Hong Kong is a Special Administrative Region, not mainland China. It has the highest real prices in the whole game, so keeping it at the top is right, but the label "China" may surprise players.

---

## Question 2: does the section order by average price hold up?

Averages of the Numbeo city-centre figures above (USD/m², rough; gaps and stale pages included as noted; Brazil from FipeZAP; Japan's Nagoya/Yokohama and the AUD, GBP, EUR conversions at my assumed rates):

| Section | Game average | Rough real average (USD/m²) | Cities missing or unusable |
|---|---|---|---|
| Africa | 109 | about 1,700 | Accra |
| South America | 123 | about 2,500 | none (Brazil from FipeZAP) |
| Russia | 118 | about 4,100 | Nizhny Novgorod, Vladivostok |
| Japan | 140 | about 5,000 | none |
| UK | 258 | about 6,500 | none |
| USA | 415 | about 8,000 | none (two pages stale) |
| Germany | 268 | about 8,400 | Frankfurt unusable |
| Australia | 143 | about 10,000 | Newcastle unusable |
| China | 431 | about 11,200 | none |

Findings:

- **Africa lowest and China highest: holds**, on every measure I used.
- **Australia is the big outlier.** The game puts it fifth (average 143, between Japan and the UK); real prices (Numbeo and Cotality medians, both showing Sydney around Tokyo-to-London level and Brisbane/Adelaide/Perth/Canberra all above AUD 840,000) put it above the UK, USA and Germany. Confidence: medium, because the Numbeo Australian pages are noisy, but the Cotality medians are consistent with it.
- **Russia vs South America**: real averages are within noise of each other (Russia is pulled up by Moscow alone; most Russian cities are about 2,500 to 4,500 USD/m², most South American ones about 2,500 to 2,800). Game order (Russia below South America) is defensible; no change recommended. Low confidence either way.
- **USA vs Germany**: these are within about 5% of each other; no change recommended.
- **UK below Germany and the USA**: holds, though the gap is smaller than in the game (258 vs 268 vs 415).
- **Scale**: game prices are not proportional to real values. Tokyo (real about 10,900 USD/m², about the same as London's mid-range) is 220, Hong Kong (about 28,900) is only 600, and Sydney (about 13,200) is 220 while Seattle (about 7,600) is 280. Fine for "loosely based", but this is why section averages rank differently from real ones.

## Question 3: landmarks

I web-checked only the three below; the rest I judge correct from general knowledge, so treat "OK" on those as unverified-by-source.

- **Munich: "Neuschwanstein spire" is wrong city.** Neuschwanstein is in the municipality of Schwangau near Fussen in Bavaria, about 100 km or more from Munich ([Wikipedia: Neuschwanstein Castle](https://en.wikipedia.org/wiki/Neuschwanstein_Castle); that page gave the municipality but not the distance from Munich). Suggested replacements in Munich: the Frauenkirche twin onion domes, the Neues Rathaus on Marienplatz, or the Olympiaturm. Confidence: **high**.
- **Glasgow: "Clydeside crane"** is real: the Finnieston (Stobcross) Crane on the Clyde ([Wikipedia](https://en.wikipedia.org/wiki/Finnieston_Crane)). OK. Naming it "Finnieston Crane" would be clearer.
- **New York: Statue of Liberty** stands on Liberty Island in New York Harbor, within New York City ([Wikipedia](https://en.wikipedia.org/wiki/Statue_of_Liberty)). OK.
- **Cairo: "Pyramid and Sphinx"** are at Giza, in the Greater Cairo area but not in Cairo's central governorate. Acceptable; flagged, not a change. (General knowledge.)
- **London: "Big Ben"** is the bell; the tower is the Elizabeth Tower. Acceptable and conventional. (General knowledge.)
- **Statue of Liberty/Edinburgh/Brandenburg Gate/Oriental Pearl Tower etc.**: correct and in the stated city (general knowledge).
- **Generic descriptions rather than named landmarks** (not wrong, but not checkable and hard to draw consistently): Lagos "bridge over lagoon skyline", Nairobi "acacia with skyline", Johannesburg "mine headgear", Yekaterinburg "Ural mountains", Sochi "palms and mountains", Medellin "colourful hillside houses", Santiago "Andes behind skyline", Sao Paulo "skyscraper skyline", Gold Coast "surfer and beach high-rises", Leeds "Victorian arcade roof", Manchester "brick mill chimney", Birmingham "canal narrowboat", Frankfurt "skyline with Euro tower" (the Euro sculpture and old ECB tower are in Frankfurt, so OK), Shenzhen "glass skyscraper cluster", Hong Kong "Victoria Harbour skyline", Miami "Art Deco building and palm", Chongqing "hillside city with river cable car". Specific alternatives if wanted: Yekaterinburg's Vysotsky skyscraper or the Europe-Asia border obelisk; Lagos' Lekki-Ikoyi Link Bridge; Shenzhen's Ping An Finance Centre.
- Addis Ababa's "Entoto hills, cross-topped church" is plausible (Entoto Maryam church is on Entoto Hill above the city; general knowledge).

## Question 4: are the eight cities sensible picks?

Brief flags, not a redesign:

- **Africa**: sensible. All eight are major capitals/commercial hubs; Lagos, Cairo and Johannesburg are the biggest economies.
- **Russia**: sensible; Sochi (resort) and Vladivostok (Pacific port) are fine as "interesting" picks.
- **South America**: only two Brazilian cities and no Ecuador/Bolivia/Uruguay; Caracas has poor data quality but is a sensible capital. OK.
- **Japan**: sensible.
- **Australia**: Newcastle is the odd one (not a capital, no usable price data); Hobart (about AUD 744,000, Cotality Oct 2026) and Darwin (about AUD 642,000) are the omitted capitals. Gold Coast is a good pick but is not a cheap city (see above).
- **UK**: sensible. Cardiff and Belfast omitted; fine.
- **Germany**: sensible.
- **USA**: sensible. Boston omitted; fine.
- **China**: Hong Kong is an SAR (flagged above); otherwise sensible.

---

## Recommended changes

Each item gives the evidence and my confidence. None has been applied.

| # | Change | Evidence | Confidence |
|---|---|---|---|
| 1 | **Munich landmark**: replace "Neuschwanstein spire" with a Munich landmark (Frauenkirche domes, Neues Rathaus, or Olympiaturm). | Neuschwanstein is in Schwangau near Fussen, not Munich ([Wikipedia](https://en.wikipedia.org/wiki/Neuschwanstein_Castle)). | **High** |
| 2 | **Australia: move Melbourne down.** Place it at the cheap end (below Canberra and Adelaide, roughly where Perth or Adelaide are now). | Cotality median dwelling value Oct 2026: Melbourne AUD 773,027, the lowest of six capitals (Aug 2026: 786,718); Numbeo centre apartment price is below Brisbane, Adelaide and Sydney. | **Medium-high** |
| 3 | **Australia: move Gold Coast up** (mid or upper table). | Ray White/Neoval Sep 2025: Gold Coast units about AUD 956,000, above Sydney's about AUD 927,000; houses AUD 1.32m. Not covered by Cotality sources I could open. | **Medium** |
| 4 | **USA: put Chicago below Seattle**, and raise Seattle to the Miami/DC/LA tier. | Numbeo centre: Chicago about 3,450 vs Seattle about 7,590 USD/m²; price-to-income Chicago 3.7 vs Seattle 5.1. Chicago's page is dated Jun 2025. | **Medium-high** |
| 5 | **UK: swap Bristol and Edinburgh** (Bristol above Edinburgh). | Hometrack Jul 2026 average GBP 341,200 (Bristol) vs 284,700 (Edinburgh); Numbeo about 6,816 vs 6,328 USD/m². Both sources agree. | **Medium** |
| 6 | **UK: lower Glasgow** to the Liverpool/Leeds end. | Hometrack Jul 2026: Glasgow GBP 164,700 is the lowest of the eight; Numbeo about level with Liverpool and Leeds. | **Medium** |
| 7 | **Japan: swap Fukuoka and Kobe** (Kobe cheaper than Fukuoka). | 2026 public land prices: Kobe about 278,000 vs Fukuoka about 663,000 yen/m²; Numbeo has them roughly level, with Fukuoka higher. | **Medium-low** (aggregator source does not say it is residential) |
| 8 | **Africa: revisit the order.** Cairo and Johannesburg are the cheapest on Numbeo (about 590 and 920 USD/m²), Lagos the dearest (about 3,220), Addis Ababa and Cape Town about 1,950. A data-based order would be Cairo, Johannesburg, Nairobi, Cape Town/Addis Ababa, Casablanca, Lagos. | Numbeo only; Numbeo's African samples are small and Accra's page looks broken. If prestige or GDP is the design intent, leave as is. | **Low** |
| 9 | **South America: Medellin up, Rio and Sao Paulo down** relative to Lima, Santiago, Buenos Aires and Bogota. | Numbeo: Medellin about 4,000 vs others 2,460 to 2,820 USD/m²; FipeZAP Jul 2026: Rio about 11,131 and Sao Paulo about 12,099 BRL/m² (about 2,100 to 2,200 USD at my assumed 5.4 BRL/USD). | **Low-medium** (exchange-rate dependent; consider this optional) |
| 10 | **Section order: move Australia above the UK** (and probably above Germany/USA; the evidence puts it near China). | Rough real averages above. | **Medium-low** (Numbeo Australian pages are noisy; Cotality medians are per dwelling) |
| 11 | **Germany: consider lowering Stuttgart and Frankfurt below Berlin/Hamburg/Dusseldorf.** | Numbeo price-to-income and Stuttgart page (Apr 2025). Frankfurt's centre price page is from 2017. | **Low** (do a second source check before acting) |
| 12 | **Russia: Nizhny Novgorod** probably belongs above Yekaterinburg, not tied for cheapest. | New-build prices Jan 2026: about 215,100 vs 180,900 RUB/m² (different measure from Numbeo, which has no Nizhny page). | **Low** |
| 13 | **Optional: add a source note for Hong Kong** (SAR) or rename the China section "China and Hong Kong". | Hong Kong is an SAR. | n/a (design call) |

No change recommended: Russia vs South America section order; USA vs Germany section order; China's Shenzhen/Beijing/Shanghai order (Numbeo's two measures disagree); Sochi (Numbeo's low reading contradicts its reputation and I have no second source).

## Cities I could not verify (no usable figure)

- **Accra**: Numbeo page internally inconsistent (centre about 938 vs outside-centre about 26,100 USD/m²).
- **Newcastle (Australia)**: no median value in any source I opened; Numbeo's figure and range are implausible.
- **Frankfurt**: only an October 2017 Numbeo reading.
- **Nizhny Novgorod**: no Numbeo page; only a new-build figure from one article.
- **Rio de Janeiro and Sao Paulo (Numbeo)**: Numbeo unusable (no page / June 2021); rely on FipeZAP.
- **Stuttgart, Santiago, Osaka, San Francisco, New York, Chicago**: figures exist but are dated (2019 to Jun 2025); ranks plausible, figures stale.
- **Japanese cities in general**: no usable per-m² residential table; ranking relies on an aggregator's average land prices plus noisy Numbeo.
- **Perth and Gold Coast (Numbeo)**: currency not stated on the page.
- **All landmarks except Munich, Glasgow and New York**: not web-checked.
