const noAnswerMessage = "The server did not answer. Check your connection and try again.";

/**
 * Runs the request of a form and answers with the message to show, or null when it went through.
 * `request` answers the same way for a refusal it knows. When it throws instead, as `fetch` does
 * without a connection, the message says so, and the form can be sent again.
 */
export async function problemOf(request: () => Promise<string | null>): Promise<string | null> {
  try {
    return await request();
  } catch (cause) {
    console.error("The request of a form failed.", cause);
    return noAnswerMessage;
  }
}
