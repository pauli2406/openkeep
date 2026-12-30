import { UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { describe, expect, it } from "vitest";

import { AuthService } from "../src/auth/auth.service";

const SECRET = "test-refresh-secret-test-refresh-secret";

function createService() {
  const jwt = new JwtService({});
  const database = {
    get db(): never {
      throw new Error("A rejected token must not reach the database");
    },
  };
  const service = new AuthService(database as never, { get: () => SECRET } as never, jwt);
  const sign = (expiresIn: number, secret = SECRET) =>
    jwt.sign({ sub: "u-1", email: "a@example.com", type: "refresh", jti: "s-1" }, { secret, expiresIn });
  return { service, sign };
}

describe("refreshing with a token that does not verify", () => {
  it.each([
    ["expired", (sign: ReturnType<typeof createService>["sign"]) => sign(-10)],
    ["signed with another secret", (sign: ReturnType<typeof createService>["sign"]) => sign(60, "other")],
    ["malformed", () => "not-a-token"],
  ])("answers 401 when it is %s", async (_state, tokenFrom) => {
    const { service, sign } = createService();

    await expect(service.refresh(tokenFrom(sign))).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it("still signs out quietly", async () => {
    const { service, sign } = createService();

    await expect(service.logout(sign(-10))).resolves.toBeUndefined();
  });
});
