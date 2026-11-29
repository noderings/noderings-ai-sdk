// A read-only NodeRings agent: it can search plans and look at servers, DNS and SSH keys, but has
// no tool that changes anything. Run with NODERINGS_TOKEN and an AI Gateway key (or swap the model
// for a provider instance such as openai("gpt-5-mini")).
import { nodeRingsTools } from "@noderings/ai-sdk";
import { isStepCount, ToolLoopAgent } from "ai";

const agent = new ToolLoopAgent({
  model: "openai/gpt-5-mini",
  instructions:
    "You answer questions about the user's NodeRings servers, DNS zones and the hosting marketplace. " +
    "Quote prices only from noderings_search_plans or noderings_get_plan results.",
  tools: nodeRingsTools({ maxListItems: 20 }),
  stopWhen: isStepCount(8),
});

const result = await agent.generate({
  prompt: process.argv.slice(2).join(" ") || "Give me an overview of my servers and the cheapest 1 vCPU plan in Ashburn.",
});

console.log(result.text);
