// Copyright 2026 Element Creations Ltd.
//
// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
// Please see LICENSE files in the repository root for full details.

// @vitest-environment happy-dom

import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  mockChangePasswordMutation,
  mockPasswordChangeQuery,
} from "../../src/gql/graphql";
import { renderPage, server } from "./render";

const strengthCheck = vi.hoisted(() => Promise.withResolvers<void>());

// Hold back the lazily-loaded strength check, as a slow connection would
vi.mock("../../src/utils/password_complexity", async (importOriginal) => {
  await strengthCheck.promise;
  return importOriginal();
});

// Radix's form enumerates `input.validity`. In happy-dom that yields only an
// internal `element` property, which Radix takes for a built-in error and then
// skips the custom matchers. Return the standard flags, as browsers do.
beforeEach(() => {
  const proto = HTMLInputElement.prototype;
  const original = Object.getOwnPropertyDescriptor(proto, "validity")?.get;
  vi.spyOn(proto, "validity", "get").mockImplementation(function (
    this: HTMLInputElement,
  ) {
    const validity: ValidityState = original?.call(this);
    const flags = Object.getOwnPropertyNames(Object.getPrototypeOf(validity));
    return Object.fromEntries(
      flags
        .filter((flag) => flag !== "constructor")
        .map((flag) => [flag, validity[flag as keyof ValidityState]]),
    ) as unknown as ValidityState;
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Password change page", () => {
  it("submits on the first click when the strength check loaded late", async () => {
    const onChangePassword = vi.fn();
    server.use(
      mockPasswordChangeQuery(() =>
        HttpResponse.json({
          data: {
            viewer: { __typename: "User", id: "user-id" },
            siteConfig: { minimumPasswordComplexity: 3 },
          },
        }),
      ),
      mockChangePasswordMutation(({ variables }) => {
        onChangePassword(variables.newPassword);
        return HttpResponse.json({
          data: { setPassword: { status: "ALLOWED" } },
        });
      }),
    );

    const password = "correct-horse-battery-staple-42";
    const user = userEvent.setup();
    await renderPage("/password/change");
    await user.type(screen.getByLabelText("Current password"), "old-password");
    await user.type(screen.getByLabelText("New password"), password);
    await user.type(
      screen.getByLabelText("Enter new password again"),
      password,
    );

    await act(async () => strengthCheck.resolve());
    await screen.findByText("Very strong password");

    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(onChangePassword).toHaveBeenCalledWith(password),
    );
  });
});
