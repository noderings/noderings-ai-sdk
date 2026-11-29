import { nodeRingsTools } from "@noderings/ai-sdk";
import { generateText, isStepCount } from "ai";

const { text } = await generateText({
  model: "openai/gpt-5-mini", // any tool-calling model; AI Gateway model id or a provider instance
  tools: nodeRingsTools(), // read-only by default; reads NODERINGS_TOKEN
  stopWhen: isStepCount(5),
  prompt: "Which of my NodeRings servers are stopped, and what does a 2 vCPU plan in Frankfurt cost?",
});

console.log(text);
