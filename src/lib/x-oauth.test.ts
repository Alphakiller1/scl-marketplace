import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";

import {
  buildXAuthorizeUrl,
  codeChallengeFor,
  DEFAULT_X_SCOPES,
  generateXPkceState,
  missingScopes,
  parseXPkceCookie,
  serializeXPkceCookie,
  xOAuthScopes,
  xRedirectUri,
} from "@/lib/x-oauth";

const SECRET = "test-client-secret";

function withEnv(
  vars: Record<string, string | undefined>,
  run: () => void,
): void {
  const previous = new Map<string, string | undefined>();
  for (const [key, value] of Object.entries(vars)) {
    previous.set(key, process.env[key]);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    run();
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test("scopes: media is requested, which is the whole reason this flow exists", () => {
  // The portal's token dialog offers 20 scopes and `media` is not among them;
  // the authorize endpoint grants it. If this stops being requested, recap
  // graphics silently stop uploading.
  withEnv({ X_OAUTH_SCOPES: undefined }, () => {
    assert.ok(xOAuthScopes().includes("media"));
  });
});

test("scopes: DM access is never requested", () => {
  withEnv({ X_OAUTH_SCOPES: undefined }, () => {
    const scopes = xOAuthScopes();
    assert.ok(!scopes.includes("dm.read"));
    assert.ok(!scopes.includes("dm.write"));
  });
});

test("scopes: uses the server's name `media`, not the docs' `media.write`", () => {
  withEnv({ X_OAUTH_SCOPES: undefined }, () => {
    assert.ok(!xOAuthScopes().includes("media.write"));
  });
});

test("scopes: an env override wins, so a rename is not a deploy", () => {
  withEnv({ X_OAUTH_SCOPES: "tweet.write media.write offline.access" }, () => {
    assert.deepEqual(xOAuthScopes(), [
      "tweet.write",
      "media.write",
      "offline.access",
    ]);
  });
});

test("scopes: a blank override falls back to the default", () => {
  withEnv({ X_OAUTH_SCOPES: "   " }, () => {
    assert.deepEqual(xOAuthScopes(), [...DEFAULT_X_SCOPES]);
  });
});

test("pkce: the challenge is the S256 digest of the verifier", () => {
  const challenge = codeChallengeFor("abc123");
  assert.equal(
    challenge,
    createHash("sha256").update("abc123").digest("base64url"),
  );
  assert.ok(!challenge.includes("="));
});

test("pkce: the verifier sits inside the RFC 7636 length window", () => {
  const { verifier, state } = generateXPkceState();
  assert.ok(verifier.length >= 43);
  assert.ok(verifier.length <= 128);
  assert.ok(state.length > 10);
});

test("pkce: each state is fresh", () => {
  assert.notEqual(generateXPkceState().state, generateXPkceState().state);
});

test("cookie: round-trips", () => {
  const pkce = generateXPkceState();
  const parsed = parseXPkceCookie(serializeXPkceCookie(pkce, SECRET), SECRET);
  assert.deepEqual(parsed, pkce);
});

test("cookie: a tampered payload is rejected", () => {
  const cookie = serializeXPkceCookie(generateXPkceState(), SECRET);
  const separator = cookie.lastIndexOf(".");
  const payload = cookie.slice(0, separator);
  const signature = cookie.slice(separator + 1);
  assert.equal(
    parseXPkceCookie(`${payload.slice(0, -2)}XX.${signature}`, SECRET),
    null,
  );
});

test("cookie: a cookie signed with another secret is rejected", () => {
  const cookie = serializeXPkceCookie(generateXPkceState(), "other-secret");
  assert.equal(parseXPkceCookie(cookie, SECRET), null);
});

test("cookie: junk is rejected without throwing", () => {
  assert.equal(parseXPkceCookie(undefined, SECRET), null);
  assert.equal(parseXPkceCookie("", SECRET), null);
  assert.equal(parseXPkceCookie("no-separator", SECRET), null);
  assert.equal(parseXPkceCookie(".sig", SECRET), null);
});

test("authorize url: carries S256, the state and the media scope", () => {
  withEnv({ X_OAUTH_SCOPES: undefined }, () => {
    const pkce = generateXPkceState();
    const url = new URL(
      buildXAuthorizeUrl({
        clientId: "cid",
        redirectUri: "https://example.com/api/x/callback",
        pkce,
      }),
    );
    assert.equal(url.origin + url.pathname, "https://x.com/i/oauth2/authorize");
    assert.equal(url.searchParams.get("response_type"), "code");
    assert.equal(url.searchParams.get("code_challenge_method"), "S256");
    assert.equal(
      url.searchParams.get("code_challenge"),
      codeChallengeFor(pkce.verifier),
    );
    assert.equal(url.searchParams.get("state"), pkce.state);
    assert.ok(url.searchParams.get("scope")?.split(" ").includes("media"));
  });
});

test("missingScopes: names what X withheld", () => {
  withEnv({ X_OAUTH_SCOPES: undefined }, () => {
    assert.deepEqual(
      missingScopes("tweet.read tweet.write users.read offline.access"),
      ["media"],
    );
  });
});

test("missingScopes: empty when the grant matched the request", () => {
  withEnv({ X_OAUTH_SCOPES: undefined }, () => {
    assert.deepEqual(
      missingScopes("tweet.read tweet.write users.read media offline.access"),
      [],
    );
  });
});

test("missingScopes: the real portal grant is missing media", () => {
  withEnv({ X_OAUTH_SCOPES: undefined }, () => {
    // Verbatim from the token the X portal actually minted on 2026-12-23.
    const granted =
      "tweet.moderate.write offline.access dm.read tweet.write users.read dm.write tweet.read";
    assert.ok(missingScopes(granted).includes("media"));
  });
});

test("missingScopes: an empty grant is entirely missing", () => {
  withEnv({ X_OAUTH_SCOPES: undefined }, () => {
    assert.deepEqual(missingScopes(""), [...DEFAULT_X_SCOPES]);
  });
});

test("redirect uri: defaults to the callback on the current origin", () => {
  withEnv({ X_OAUTH_REDIRECT_URI: undefined }, () => {
    assert.equal(
      xRedirectUri("https://sportscappersleaderboard.com"),
      "https://sportscappersleaderboard.com/api/x/callback",
    );
  });
});

test("redirect uri: the configured value wins, since X matches it exactly", () => {
  withEnv(
    {
      X_OAUTH_REDIRECT_URI:
        "https://sportscappersleaderboard.com/api/x/callback",
    },
    () => {
      assert.equal(
        xRedirectUri("https://preview.vercel.app"),
        "https://sportscappersleaderboard.com/api/x/callback",
      );
    },
  );
});
