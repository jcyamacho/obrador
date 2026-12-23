import { describe, expect, it } from "bun:test";
import { deleteUser, type UserDeletion } from "@/lib/user-deletion.ts";

function recordedDeletion(overrides: Partial<UserDeletion> = {}) {
  const done: string[] = [];
  const deletion: UserDeletion = {
    block: async () => {
      done.push("block");
    },
    deleteImages: async () => {
      done.push("images");
    },
    deleteData: async () => {
      done.push("data");
    },
    deleteAccount: async () => {
      done.push("account");
    },
    ...overrides,
  };

  return { done, deletion };
}

const fail = async () => {
  throw new Error("FOREIGN KEY constraint failed");
};

describe("deleteUser", () => {
  it("blocks the user first and deletes the account last", async () => {
    const { done, deletion } = recordedDeletion();

    await deleteUser(deletion);

    expect(done).toEqual(["block", "images", "data", "account"]);
  });

  it("needs no step for images on a website without them", async () => {
    const { done, deletion } = recordedDeletion();
    delete deletion.deleteImages;

    await deleteUser(deletion);

    expect(done).toEqual(["block", "data", "account"]);
  });

  it("keeps the account and says that the user is blocked when the data stays", async () => {
    const { done, deletion } = recordedDeletion({ deleteData: fail });

    await expect(deleteUser(deletion)).rejects.toThrow("The user is blocked now");
    expect(done).toEqual(["block", "images"]);
  });

  it("keeps the data, which holds the ids of the images, when an image stays", async () => {
    const { done, deletion } = recordedDeletion({ deleteImages: fail });

    await expect(deleteUser(deletion)).rejects.toThrow("The user is blocked now");
    expect(done).toEqual(["block"]);
  });

  it("deletes nothing when the user cannot be blocked", async () => {
    const { done, deletion } = recordedDeletion({ block: fail });

    await expect(deleteUser(deletion)).rejects.toThrow("FOREIGN KEY");
    expect(done).toEqual([]);
  });
});
