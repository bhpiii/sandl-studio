// What each hat costs at checkout. This is the price Stripe charges, so it is
// kept on the server where nobody can change it from their browser.
// Keep it matching the prices shown in products.js.

export const CURRENCY = 'gbp';

export const HATS = {
  // amount in pence: 6000 = £60. quantity: how many there are to sell; after that it shows Sold out.
  'hat-01': { name: 'Taga Hat', amount: 6000, quantity: 5 }
};

// Every country Stripe can take a shipping address from.
const ALL = (
  'AC AD AE AF AG AI AL AM AO AQ AR AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW ' +
  'BY BZ CA CD CF CG CH CI CK CL CM CN CO CR CV CW CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FO ' +
  'FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HN HR HT HU ID IE IL IM IN IO IQ IS IT JE ' +
  'JM JO JP KE KG KH KI KM KN KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MK ML MM MN MO ' +
  'MQ MR MS MT MU MV MW MX MY MZ NA NC NE NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PY ' +
  'QA RE RO RS RU RW SA SB SC SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SZ TA TC TD TF TG TH TJ TK TL TM ' +
  'TN TO TR TT TV TW TZ UA UG US UY UZ VA VC VE VG VN VU WF WS XK YE YT ZA ZM ZW ZZ'
).split(' ');

// Shipping zones, priced from Royal Mail tracked postage. amount in pence: 400 = £4.
// The buyer picks a zone next to the buy button; the checkout then only accepts addresses in that zone,
// so nobody can pick UK and type a US address. label shows on the receipt as "Shipping (UK)  £4".
const UK = ['GB', 'GG', 'JE', 'IM'];
const EUROPE = (
  'AD AL AM AT AX AZ BA BE BG CH CY CZ DE DK EE ES FI FO FR GE GI GL GR HR HU IE IS IT LI LT LU LV ' +
  'MC MD ME MK MT NL NO PL PT RO RS SE SI SJ SK SM TR UA VA XK'
).split(' ');
// Not shipped to: Russia and Belarus (postal and sanctions restrictions), and Stripe's "unknown" code.
const NOT_SHIPPED = ['RU', 'BY', 'ZZ'];

export const ZONES = {
  uk:     { label: 'UK',            amount: 400,  countries: UK },
  europe: { label: 'Europe',        amount: 1200, countries: EUROPE },
  world:  { label: 'Rest of world', amount: 1700, countries: ALL.filter(c => !UK.includes(c) && !EUROPE.includes(c) && !NOT_SHIPPED.includes(c)) }
};
