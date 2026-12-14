/**
 * A website request carries its address in parts and the customer's access
 * answers (floor, lift, parking, notes), and the quote keeps them where the
 * dashboard's quote page reads them. A request sent as one line has the line
 * read into its parts.
 */
import { call, check, login, register, results, workingDay } from "./lib.mjs";

console.log("Request address and access reach the quote");

const owner = await login(process.env.OWNER_EMAIL ?? "owner@moveongo.test", process.env.OWNER_PASSWORD ?? "OwnerPass123!");
const email = `req-addr-${Date.now()}@test.de`;
const token = await register(email);

let res;
let ahead = 30;
do {
  const visit = workingDay(ahead);
  let other = workingDay(ahead + 1);
  if (other === visit) other = workingDay(ahead + 2);
  res = await call("POST", "/api/requests", {
    token,
    body: {
      customerType: "private",
      contactName: "Ad Resse",
      contactFirstName: "Ad",
      contactLastName: "Resse",
      contactEmail: email,
      contactPhone: "+49 176 1112223",
      locale: "de",
      jobs: [
        {
          service: "renovation",
          address: "Oedenburgstraße 28, 58135 Hagen",
          date: visit,
          window: "10:00–12:00",
          summary: "Malerarbeiten · 30 m²",
          place: { streetName: "Oedenburgstraße", houseNumber: "28", postcode: "58135", city: "Hagen", lat: 51.35, lng: 7.47 },
          access: { floor: 3, lift: true, fit: "small", parking: "streetClose", notes: "Hinterhaus, Klingel Resse" },
        },
        { service: "disposal", address: "Königsallee 1, 40212 Düsseldorf", date: other, window: "14:00–16:00", summary: "Große Möbel × 1" },
      ],
    },
  });
  ahead += 2;
} while (res.status === 409 || (res.status === 422 && /holiday|Feiertag/i.test(res.json?.error?.message ?? "")));
check("The request is filed", res.status === 201, `HTTP ${res.status} ${res.json?.error?.message ?? res.json?.reference}`);

const quotes = (await call("GET", `/api/sales-quotes?q=${res.json?.reference}`, { token: owner })).json?.quotes ?? [];
const renovation = quotes.find((q) => q.service === "renovation");
const disposal = quotes.find((q) => q.service === "disposal");
const place = renovation?.booking?.addresses?.service;
check("The address arrives in its parts", place?.streetName === "Oedenburgstraße" && place?.houseNumber === "28" && place?.postcode === "58135" && place?.city === "Hagen", JSON.stringify(place));
const access = renovation?.booking?.access?.service;
check("Floor, lift, parking and notes arrive", access?.floor === 3 && access?.lift === true && access?.fit === "small" && access?.parking === "streetClose" && access?.notes === "Hinterhaus, Klingel Resse", JSON.stringify(access));
check("The service is set on the quote's booking", renovation?.booking?.services?.renovation === true);
const parsed = disposal?.booking?.addresses?.service;
check("A one-line address is read into its parts", parsed?.streetName === "Königsallee" && parsed?.houseNumber === "1" && parsed?.postcode === "40212" && parsed?.city === "Düsseldorf", JSON.stringify(parsed));

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
