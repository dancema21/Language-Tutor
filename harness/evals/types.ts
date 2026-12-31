export type Args = Record<string, string | string[]>;
export type ToolCall = { name: string; args: Args };
export type AgentOutput = { toolCall: ToolCall | null; text: string };
// An earlier turn: what the user asked and what the agent proposed.
export type Previous = { input: string; args: Args };
export type GoldenTestCase = {
  previous?: Previous;
  id: string;
  category: string;
  difficulty: string;
  input: string;
  expected_tool_call: ToolCall | null;
};
