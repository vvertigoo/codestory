import { z } from "zod";

export const LIMITS = {
  title: 80,
  summary: 400,
  contextItems: 4,
  contextItem: 200,
  why: 240,
  attentionItems: 2,
  attentionItem: 200,
  edgeLabel: 60,
  reason: 200,
  largeNode: 150,
  stepTitle: 60,
  stepText: 280,
  stepNodes: 3,
} as const;

const Id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/).max(64).describe("Identifier: letters, digits, '-' and '_'.");
const HunkId = z.string().regex(/^H[1-9][0-9]*$/).describe("A hunk ID from manifest.json / diff.txt, e.g. \"H17\".");
const Range = z.string().regex(/^[1-9][0-9]*-[1-9][0-9]*$/).describe("Inclusive line range \"start-end\", absolute file line numbers.");

export const HunkRef = z.union([
  HunkId,
  z.strictObject({
    hunk: HunkId,
    lines: Range.describe("Part of an add hunk (new-side lines) or del hunk (old-side lines). Not allowed on replace or file hunks."),
  }),
  z.strictObject({ file: z.string().min(1).describe("Every hunk of this file (path as in the manifest).") }),
]);

const Endpoint = z.union([
  Id.describe("Node ID: the edge attaches to the card as a whole."),
  z.strictObject({
    node: Id,
    file: z.string().min(1),
    line: z.int().min(1).describe("A changed line of the node in this file (or a line inside a context node's refs)."),
    side: z.enum(["old", "new"]).optional().describe("\"old\" to anchor on a deleted line. Default \"new\"."),
  }),
]);

const Attention = z.union([
  z.string().min(1).max(LIMITS.attentionItem).describe("What to check, when it is not about one line."),
  z.strictObject({
    text: z.string().min(1).max(LIMITS.attentionItem).describe("What to check at this line. Never put the line number here: the anchor carries it."),
    file: z.string().min(1),
    line: z.int().min(1).describe("A changed line of the node in this file (or a line inside a context node's refs), as for an edge anchor."),
    side: z.enum(["old", "new"]).optional().describe("\"old\" to anchor on a deleted line. Default \"new\"."),
  }),
]);

const NodeKind = z.enum(["logic", "interface", "data", "test", "config", "docs", "mechanical", "context"]);

const Node = z.strictObject({
  id: Id,
  kind: NodeKind,
  title: z.string().min(1).max(LIMITS.title),
  why: z.string().min(1).max(LIMITS.why).describe("Why this code exists or what role it plays. Never restate what the code does."),
  hunks: z.array(HunkRef).optional().describe("Changed code of this node. Required for every kind except context."),
  refs: z.array(z.strictObject({ file: z.string().min(1), lines: Range }))
    .optional().describe("Unchanged code at head shown by a context node. Only for kind \"context\"."),
  attention: z.array(Attention).max(LIMITS.attentionItems).optional()
    .describe("What a reviewer should check here. One sentence each. Anchor an item on its line ({ text, file, line }) whenever it is about a line."),
});

const EdgeBase = { from: Endpoint, to: Endpoint };
const Edge = z.discriminatedUnion("kind", [
  z.strictObject({ ...EdgeBase, kind: z.enum(["flow", "uses", "tests", "configures"]), label: z.string().min(1).max(LIMITS.edgeLabel).optional() }),
  z.strictObject({ ...EdgeBase, kind: z.literal("related"), label: z.string().min(1).max(LIMITS.edgeLabel) }),
]);

export const DiffRef = z.strictObject({
  base: z.string().regex(/^[0-9a-f]{40,64}$/),
  head: z.string().regex(/^[0-9a-f]{40,64}$/),
  manifest: z.string().regex(/^sha256:[0-9a-f]{64}$/),
});
export const Generator = z.strictObject({ tool: z.string().max(80).optional(), model: z.string().max(80).optional() });

export const StorySchema = z.strictObject({
  $schema: z.string().optional(),
  schema: z.literal("codestory/2"),
  diff: DiffRef,
  generator: Generator.optional(),
  overview: z.strictObject({
    title: z.string().min(1).max(LIMITS.title),
    summary: z.string().min(1).max(LIMITS.summary),
    context: z.array(z.string().min(1).max(LIMITS.contextItem)).max(LIMITS.contextItems)
      .describe("What a reader new to this codebase must know first."),
  }),
  concerns: z.array(z.strictObject({
    id: Id,
    title: z.string().min(1).max(LIMITS.title),
    summary: z.string().min(1).max(LIMITS.why),
    steps: z.array(z.strictObject({
      title: z.string().min(1).max(LIMITS.stepTitle).describe("Names the step in a few words. Shown above its column and on the zoomed-out canvas."),
      text: z.string().min(1).max(LIMITS.stepText)
        .describe("How this step follows from the previous one and what it adds. Never restate the code or a node's why."),
      nodes: z.array(Id).min(1).max(LIMITS.stepNodes).describe("Node IDs read together in this step, in reading order."),
    })).min(1).describe("The concern told in reading order. One step is one column on the canvas. Every node is in exactly one step."),
  })).min(1),
  nodes: z.array(Node).min(1),
  edges: z.array(Edge),
  unplaced: z.array(z.strictObject({
    hunks: z.array(HunkRef).min(1),
    reason: z.string().min(1).max(LIMITS.reason),
  })).optional(),
});

export type Story = z.infer<typeof StorySchema>;
export type StoryNode = Story["nodes"][number];
export type StoryEdge = Story["edges"][number];
export type Attention = z.infer<typeof Attention>;
export type Endpoint = z.infer<typeof Endpoint>;
export type HunkRefT = z.infer<typeof HunkRef>;

export function storyJsonSchema(): string {
  const s = z.toJSONSchema(StorySchema, { target: "draft-2020-12" }) as Record<string, unknown>;
  return JSON.stringify({ ...s, title: "codestory story (story.json)" }, null, 2) + "\n";
}
