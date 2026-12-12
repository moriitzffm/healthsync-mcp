import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";

async function getHealthData(env, name, args) {
  const endpoint = env.HEALTHSYNC_AGENT_ENDPOINT;
  const token = env.HEALTHSYNC_AGENT_TOKEN;

  if (!endpoint || !token) {
    throw new Error("HealthSync credentials are missing.");
  }

  const target = new URL(endpoint);

  if (
    target.protocol !== "https:" ||
    target.hostname !== "api.healthysync.app" ||
    !target.pathname.endsWith("/api/agent/health-data")
  ) {
    throw new Error("Invalid HealthSync endpoint.");
  }

  if (name === "get_sync_status") {
    target.pathname = target.pathname.replace(
      /health-data$/,
      "syncs"
    );
  }

  for (const key of ["from", "to", "type", "device_id"]) {
    if (args[key] !== undefined) {
      target.searchParams.set(key, args[key]);
    }
  }

  target.searchParams.set(
    "limit",
    String(args.limit ?? 100)
  );

  target.searchParams.set(
    "offset",
    String(args.offset ?? 0)
  );

  const response = await fetch(target, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json"
    }
  });

  if (!response.ok) {
    throw new Error(`HealthSync API returned HTTP ${response.status}`);
  }

  return await response.json();
}

function createServer(env) {
  const server = new McpServer({
    name: "healthsync-claude",
    version: "1.0.0"
  });

  server.registerTool(
    "get_health_data",
    {
      description:
        "Read Apple Health data from HealthSync, including nutrition records, daily summaries, metric catalog and workouts.",
      inputSchema: {
        from: z.string().optional(),
        to: z.string().optional(),
        type: z.string().optional(),
        limit: z.number().int().min(1).max(500).optional(),
        offset: z.number().int().min(0).optional()
      }
    },
    async (args) => {
      try {
        const data = await getHealthData(
          env,
          "get_health_data",
          args
        );

        return {
          content: [{
            type: "text",
            text: JSON.stringify(data)
          }]
        };
      } catch (error) {
        return {
          isError: true,
          content: [{
            type: "text",
            text: error.message
          }]
        };
      }
    }
  );

  server.registerTool(
    "get_sync_status",
    {
      description: "Read recent HealthSync upload batches.",
      inputSchema: {
        limit: z.number().int().min(1).max(500).optional(),
        offset: z.number().int().min(0).optional(),
        device_id: z.string().optional()
      }
    },
    async (args) => {
      try {
        const data = await getHealthData(
          env,
          "get_sync_status",
          args
        );

        return {
          content: [{
            type: "text",
            text: JSON.stringify(data)
          }]
        };
      } catch (error) {
        return {
          isError: true,
          content: [{
            type: "text",
            text: error.message
          }]
        };
      }
    }
  );

  return server;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (url.pathname !== "/mcp") {
      return new Response("HealthSync MCP server is running.", {
        status: 200
      });
    }

    if (
      !env.BRIDGE_ACCESS_TOKEN ||
      request.headers.get("Authorization") !==
        `Bearer ${env.BRIDGE_ACCESS_TOKEN}`
    ) {
      return new Response("Unauthorized", { status: 401 });
    }

    return createMcpHandler(() => createServer(env), {
      route: "/mcp"
    })(request, env, ctx);
  }
};
