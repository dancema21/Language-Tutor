export type Args = Record<string, string | string[]>;
export type ToolCall = { name: string; args: Args };
export type AgentOutput = { toolCall: ToolCall | null; text: string };
export type GoldenTestCase = {
  id: string;
  category: string;
  difficulty: string;
  input: string;
  expected_tool_call: ToolCall | null;
};
