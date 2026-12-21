const codeBlock = /^```[^\n]*\n[\s\S]*?^```[ \t]*$/gm;
const paragraphBreak = /\n[ \t]*\n/;
const endsWithQuestion = /[?？][\s*_"'»”)\]]*$/u;

function lastParagraphOf(reply: string): string {
  const prose = reply.replace(codeBlock, '\n\n').trim();
  return prose.split(paragraphBreak).at(-1)?.trim() ?? '';
}

export function endsByAskingTheUser(reply: string): boolean {
  return endsWithQuestion.test(lastParagraphOf(reply));
}

export const askOnTheCardReminder =
  'Your reply ends with a question to the user in prose, which the board does not show on the card. ' +
  'Ask it again with the AskUserQuestion tool, after `tabline plan start <n>` for the step it is about ' +
  '(add the step with `tabline plan add` if the card does not have it yet), approvals to push, deploy or publish included. ' +
  'If the question was not meant for the user, finish with one short line; do not repeat your reply.';
