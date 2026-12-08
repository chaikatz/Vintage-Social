import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { clientKey, networkOf } from "@/takedown/clientKey";

/**
 * The connection code: an address cut to its network and signed with a
 * secret only the website holds. The database sees the code alone, so it
 * can tell one sender from many without ever holding where anyone is.
 */

const SECRET = "test-client-secret-0123456789";

describe("the connection code", () => {
  it("is 64 lowercase hex characters, the HMAC of the network and nothing else", () => {
    const code = clientKey("203.0.113.42", SECRET);
    expect(code).toMatch(/^[a-f0-9]{64}$/);
    expect(code).toBe(createHmac("sha256", SECRET).update("203.0.113.0/24").digest("hex"));
    // Neither the address nor the network is in it, and it changes with the secret.
    expect(code).not.toContain("203");
    expect(clientKey("203.0.113.42", "another-secret")).not.toBe(code);
  });

  it("is the same for two addresses in one IPv4 /24, and different across them", () => {
    expect(clientKey("203.0.113.42", SECRET)).toBe(clientKey("203.0.113.7", SECRET));
    expect(clientKey("203.0.113.42", SECRET)).not.toBe(clientKey("203.0.114.42", SECRET));
    expect(networkOf("203.0.113.255")).toBe("203.0.113.0/24");
  });

  it("is the same for two addresses in one IPv6 /48, however they are written", () => {
    const a = clientKey("2001:db8:85a3::1", SECRET);
    expect(a).toMatch(/^[a-f0-9]{64}$/);
    expect(clientKey("2001:0DB8:85A3:ffff:0000:8a2e:0370:7334", SECRET)).toBe(a);
    expect(clientKey("[2001:db8:85a3:1::9]", SECRET)).toBe(a);
    expect(clientKey("2001:db8:85a4::1", SECRET)).not.toBe(a);
    expect(networkOf("2001:0db8:0000:42::1")).toBe("2001:db8:0::/48");
    expect(networkOf("fe80::1%en0")).toBe("fe80:0:0::/48");
    expect(networkOf("::1")).toBe("0:0:0::/48");
  });

  it("reads an IPv4 address carried in IPv6 as that IPv4 address", () => {
    expect(networkOf("::ffff:203.0.113.42")).toBe("203.0.113.0/24");
    expect(networkOf("::FFFF:cb00:712a")).toBe("203.0.113.0/24");
    expect(clientKey("::ffff:203.0.113.42", SECRET)).toBe(clientKey("203.0.113.9", SECRET));
  });

  it("is nothing for anything that is not an address", () => {
    for (const junk of [
      "",
      " ",
      "unknown",
      "localhost",
      "203.0.113",
      "203.0.113.256",
      "203.0.113.042",
      "203.0.113.42:443",
      "203.0.113.42, 10.0.0.1",
      "2001:db8::85a3::1",
      "2001:db8:85a3:0:0:8a2e:370:7334:1",
      "1:2:3:4:5:6:7::8",
      "2001:db8:zzzz::1",
      "::ffff:203.0.113.999",
      "<script>",
    ]) {
      expect(networkOf(junk), junk).toBe("");
      expect(clientKey(junk, SECRET), junk).toBe("");
    }
  });

  it("is nothing without a secret, so no unsigned network ever leaves the server", () => {
    expect(clientKey("203.0.113.42", "")).toBe("");
    expect(clientKey("2001:db8:85a3::1", "")).toBe("");
  });
});
