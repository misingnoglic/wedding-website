import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  estimateDriveFromCape,
  getMapsUrl,
  inferAreaFromCoords,
  parseGoogleMapsPlaceUrl,
} from "./recommendations";

describe("recommendations helpers", () => {
  it("parses place name and exact !3d/!4d pin coordinates from Google Maps URLs", () => {
    const url =
      "https://www.google.com/maps/place/Sead+Soul+to+Table/@22.8992046,-109.8694254,17z/data=!3m1!4b1!4m6!3m5!1s0x86af4b36eea884d7:0x4f4afcb8c74af53a!8m2!3d22.8991997!4d-109.8668505!16s/g/11krjqf_ld";
    const parsed = parseGoogleMapsPlaceUrl(url);
    assert.equal(parsed.name, "Sead Soul to Table");
    assert.equal(parsed.lat, 22.8991997);
    assert.equal(parsed.lng, -109.8668505);
  });

  it("infers Cabo San Lucas vs San José del Cabo from coordinates", () => {
    assert.equal(inferAreaFromCoords(22.8884, -109.904), "csl");
    assert.equal(inferAreaFromCoords(23.0636, -109.6963), "sjd");
  });

  it("estimates drive times from The Cape", () => {
    assert.equal(estimateDriveFromCape(22.8986, -109.8699), "At The Cape");
    assert.equal(estimateDriveFromCape(22.8992, -109.8668), "~5 min from The Cape");
    assert.equal(estimateDriveFromCape(23.0636, -109.6963), "~30–35 min from The Cape");
  });

  it("builds OS-appropriate map links", () => {
    const rec = {
      name: "Sead Soul to Table",
      lat: 22.8992,
      lng: -109.8668,
      googleMapsUrl: "https://maps.app.goo.gl/zRMpU1kfBSgpfxZ59",
    };
    assert.equal(getMapsUrl(rec, "desktop"), rec.googleMapsUrl);
    assert.match(getMapsUrl(rec, "ios"), /^https:\/\/maps\.apple\.com\/\?ll=22\.8992,-109\.8668/);
    assert.match(getMapsUrl(rec, "android"), /^geo:22\.8992,-109\.8668\?q=/);
  });
});
