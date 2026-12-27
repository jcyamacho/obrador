import type { ReactNode } from "react";

/**
 * Every text of the website in English, grouped by the page or the feature that shows it. A text
 * that holds a value is a function. One with a link or bold words in it takes them as parameters,
 * so that each language can put them where its grammar needs them.
 */
export const en = {
  common: {
    name: "Name",
    email: "Email",
    password: "Password",
    signIn: "Sign in",
    backToHome: "Back to the home page",
    backToSignIn: "Back to sign in",
    backToAccount: "Back to your account",
    tryAgain: "Try again",
  },

  home: {
    description: "The starting page of a new website.",
    title: "Your website is up.",
    introduction:
      "This page is the starting point. Tell the agent what your website is for, and it turns this into it.",
    editWithAgent: "Edit with the agent",
    signInToStart: "Sign in to start",
    ownerSignsIn: "The owner of this website signs in to reach the agent.",
    stepsTitle: "How a change gets made",
    step: (position: number) => `Step ${position}`,
    steps: [
      {
        title: "Ask the agent",
        body: "Describe the change in your own words, in the agent's chat.",
      },
      {
        title: "Look at it",
        body: "The preview shows the change as it is being made.",
      },
      {
        title: "Say “publish”",
        body: "Nothing reaches your website until you ask for it.",
      },
    ],
  },

  header: {
    adminPages: "Admin pages",
    admin: "Admin",
    yourAccount: (name: string) => `Your account: ${name}`,
    signOut: "Sign out",
  },

  dock: {
    label: "Website administration",
    move: "Move these buttons: drag, or press the arrow keys",
    editWithAgent: "Edit with the agent",
    seeInPreview: "See this page in the preview",
    openPanel: "Open the panel",
  },

  newVersion: {
    notice: "A new version of this site is available.",
    reload: "Reload",
  },

  notFound: {
    title: "Page not found",
    body: "There is nothing at this address.",
  },

  routeError: {
    title: "Something went wrong",
    body: "The page could not be loaded.",
  },

  forbidden: {
    title: "You do not have access",
    body: "That page is for administrators. Ask an administrator to change your role if you need it.",
  },

  login: {
    title: "Sign in",
    description: "Use the email and password of your account.",
    passwordWasChanged: "Your password was changed. Sign in with the new one.",
    submitting: "Signing in…",
    createAccount: "Create an account",
    forgotPassword: "Forgot password?",
    failed: "Sign-in failed. Try again.",
  },

  signup: {
    title: "Create an account",
    description: "It takes a name, an email and a password.",
    submit: "Create account",
    submitting: "Creating account…",
    alreadyRegistered: "Already have an account?",
    failed: "Sign-up failed. Try again.",
    closedTitle: "Sign-up is closed",
    closedBody: "New accounts are not being accepted right now. If you already have one, sign in.",
    checkEmailTitle: "Check your email",
    checkEmailDescription: "We sent a message to your address.",
    /** `signIn` makes a link to the sign-in page with the words it gets. */
    checkEmailBody: (signIn: (words: string) => ReactNode) => (
      <>
        Open its link to verify your address, then {signIn("sign in")}. If you already had an
        account, the message says so.
      </>
    ),
  },

  forgotPassword: {
    title: "Forgot password",
    description: "We send a link to choose a new one.",
    submit: "Send reset link",
    submitting: "Sending…",
    failed: "The request could not be sent. Try again.",
    requestedTitle: "Check your email",
    requestedDescription: "The request was received.",
    requestedBody:
      "If the address has an account, a link to choose a new password is on its way. The link works for a limited time.",
    offTitle: "Password recovery is off",
    offBody:
      "This site cannot send a reset link. Ask an administrator to set a new password for you.",
  },

  resetPassword: {
    title: "Choose a new password",
    description: "Then sign in with it.",
    submit: "Save new password",
    submitting: "Saving…",
    expiredTitle: "This link no longer works",
    expiredBody: "Reset links expire and work only once. Request a new one to choose a password.",
    requestNewLink: "Request a new link",
  },

  changePassword: {
    title: "Change password",
    signedInAs: (email: string) => `Signed in as ${email}.`,
    temporaryTitle: "This password is temporary",
    temporaryBody: "The rest of the site opens once you have chosen your own password.",
    submit: "Change password",
    submitting: "Changing…",
  },

  passwordForm: {
    current: "Current password",
    new: "New password",
    repeat: "New password, again",
    enterCurrent: "Enter your current password.",
    tooShort: (minimum: number) => `Use at least ${minimum} characters.`,
    tooLong: (maximum: number) => `Use at most ${maximum} characters.`,
    notRepeated: "The two passwords do not match.",
    unchanged: "Choose a password different from the current one.",
    failed: "The password was not changed. Try again.",
  },

  account: {
    title: "Your account",
    description: "Only you can see and change what is on this page.",
    signInTitle: "Sign-in",
    signInDescription: "The name people see, and the email you sign in with.",
    emailIsFixed: "This installation cannot verify a new address, so the email stays as it is.",
    photoTitle: "Photo",
    photoDescription: "Shown next to your name across the site.",
    passwordTitle: "Password",
    passwordDescription: "Choose a new one; you come back here after.",
    changePassword: "Change password",
  },

  nameForm: {
    submit: "Save name",
    submitting: "Saving…",
    saved: "Name saved.",
    failed: "The name was not saved.",
    enterName: "Enter your name.",
    tooLong: (maximum: number) => `Use at most ${maximum} characters.`,
  },

  photo: {
    file: "Photo file",
    upload: "Upload photo",
    change: "Change photo",
    remove: "Remove",
    uploading: "Uploading…",
    removing: "Removing…",
    saved: "Photo saved.",
    removed: "Photo removed.",
    failed: "The photo was not saved. Try again.",
    formats: "JPEG, PNG, WebP, GIF or AVIF.",
    formatsAndLimit: (limit: string) => `JPEG, PNG, WebP, GIF or AVIF, up to ${limit}.`,
  },

  upload: {
    largerThan: (limit: string) => `This file is larger than ${limit}. Choose a smaller image.`,
    failed: "The upload did not go through. Try again.",
    // The keys are the codes that the media service sends.
    byCode: {
      too_large: "This file is too large. Choose a smaller image.",
      too_many_pixels: "This image has too many pixels. Choose a smaller one.",
      unsupported_type: "This file is not a JPEG, PNG, WebP, GIF or AVIF image.",
      undecodable: "This image is damaged. Try another one.",
      quota_exceeded:
        "Your image storage is full. Remove images you no longer use, then try again.",
      unauthenticated: "You are signed out. Sign in again, then upload the image.",
      password_change_required: "Change your temporary password first, then upload the image.",
      busy: "Too many images are being processed. Try again in a moment.",
      disk_full: "This site has no space left for images. Contact an administrator of this site.",
    },
  },

  admin: {
    title: "Admin",
    description: "Manage who can use the app.",
    loading: "Loading users…",
    failed: "The change could not be saved.",

    signup: "Sign-up",
    allowSignup: "Allow sign-up",
    signupOpen: "Open",
    signupOpenBody: "Anyone can create an account.",
    signupClosed: "Closed",
    signupClosedBody: "Nobody can create an account. Existing users can still sign in.",

    users: "Users",
    /** Read aloud after the number, which is not part of this text. */
    usersAfterCount: (total: number) => (total === 1 ? "user" : "users"),
    role: "Role",
    actions: "Actions",
    noUsersTitle: "No users found",
    noUsersBody: (search: string) => `No email contains “${search}”.`,
    searchByEmail: "Search by email",
    clearSearch: "Clear search",
    pages: "Pages of users",
    range: (first: number, last: number, total: number) => `${first}–${last} of ${total}`,
    previousPage: "Previous",
    nextPage: "Next",

    you: "You",
    blocked: "Blocked",
    roleAdmin: "Admin",
    roleUser: "User",
    actionsFor: (email: string) => `Actions for ${email}`,
    makeAdmin: "Make admin",
    makeUser: "Make user",
    resetPassword: "Reset password…",
    block: "Block",
    unblock: "Unblock",
    delete: "Delete…",
  },

  userDialog: {
    cancel: "Cancel",
    done: "Done",
    copy: "Copy",
    copied: "Copied",
    resetTitle: "Reset the password?",
    resetBody: (email: ReactNode) => (
      <>
        This will sign {email} out on all devices, and their current password will stop working.
        You'll get a temporary password to give them. They must change it when they sign in.
      </>
    ),
    reset: "Reset password",
    resetting: "Resetting…",
    deleteTitle: "Delete this user?",
    deleteBody: (email: ReactNode) => (
      <>
        This will delete {email}'s account, profile and photo. You can't undo this. Other images
        they uploaded will stay. If you only want to keep them out, block them instead.
      </>
    ),
    delete: "Delete user",
    deleting: "Deleting…",
    temporaryPassword: "Temporary password",
    temporaryPasswordBody: (email: ReactNode) => (
      <>Give it to {email}, who must choose a new one after signing in. You cannot see it again.</>
    ),
  },

  /** What the admin page shows when the auth server refuses a change. */
  userAdministration: {
    listFailed: "The auth server could not list the users.",
    roleFailed: "The auth server could not change the role.",
    accountFailed: "The auth server could not delete the account.",
    blockFailed: "The auth server could not block the user.",
    unblockFailed: "The auth server could not unblock the user.",
    deleteFailed: "The user is blocked now, but could not be deleted. Try again.",
    resetFailed: (status: number) => `The auth server answered ${status} to the password reset.`,
    settingsFailed: (status: number) =>
      `The auth server answered ${status} to the settings change.`,
  },

  authError: {
    // The keys are the codes and the HTTP statuses that the auth server sends.
    byCode: {
      INVALID_EMAIL_OR_PASSWORD: "The email or the password is not correct.",
      INVALID_EMAIL: "Enter a valid email address.",
      INVALID_PASSWORD: "The current password is not correct.",
      PASSWORD_UNCHANGED: "Choose a password different from the current one.",
      PASSWORD_TOO_SHORT: "The password is too short.",
      PASSWORD_TOO_LONG: "The password is too long.",
      USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL:
        "An account with this email already exists. Sign in or use another email.",
      EMAIL_NOT_VERIFIED:
        "Verify your email address first. Open the link in the email we sent you.",
      SIGNUP_DISABLED: "Sign-up is closed.",
      BANNED_USER: "This account is blocked. Contact an administrator of this site.",
      USER_NOT_FOUND: "This user does not exist.",
    },
    byStatus: {
      401: "Your session has ended. Sign in again.",
      403: "You are not allowed to do this.",
      429: "Too many attempts. Wait a moment and try again.",
    },
    noAnswer: "The server did not answer. Check your connection and try again.",
  },
};
