import { describe, expect, it } from "bun:test";
import { deleteUser, type UserDeletion } from "@/lib/user-deletion.ts";

function recordedDeletion(overrides: Partial<UserDeletion> = {}) {
  const done: string[] = [];
  const deletion: UserDeletion = {
    block: async () => {
      done.push("block");
    },
    readPhoto: async () => "photo-1",
    deleteImage: async (imageId) => {
      done.push(imageId);
      return true;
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

    expect(done).toEqual(["block", "photo-1", "data", "account"]);
  });

  it("asks for no image when the user had no photo", async () => {
    const { done, deletion } = recordedDeletion({ readPhoto: async () => null });

    await deleteUser(deletion);

    expect(done).toEqual(["block", "data", "account"]);
  });

  it("keeps the account and says that the user is blocked when the data stays", async () => {
    const { done, deletion } = recordedDeletion({ deleteData: fail });

    await expect(deleteUser(deletion)).rejects.toThrow("The user is blocked now");
    expect(done).toEqual(["block", "photo-1"]);
  });

  it("keeps the data, which holds the photo's id, when the photo stays", async () => {
    const { done, deletion } = recordedDeletion({ deleteImage: async () => false });

    await expect(deleteUser(deletion)).rejects.toThrow("The user is blocked now");
    expect(done).toEqual(["block"]);
  });

  it("deletes nothing when the user cannot be blocked", async () => {
    const { done, deletion } = recordedDeletion({ block: fail });

    await expect(deleteUser(deletion)).rejects.toThrow("FOREIGN KEY");
    expect(done).toEqual([]);
  });
});
