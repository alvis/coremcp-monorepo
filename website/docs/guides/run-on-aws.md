---
title: Run on AWS
description: Where Core MCP fits on AWS, and what to do about sessions and gateways.
---

Core MCP is an ordinary web server that listens on a port, so it runs wherever a container does. The choice on AWS comes down to who your clients are, and whether you want AWS to run a gateway for you.

## Containers or Lambda

| You need                                                                           | Good place to run                                            |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Long calls, open streams, or [questions passed across](./pass-questions-across.md) | Containers, for example on ECS or EKS behind a load balancer |
| Short tool calls that come and go                                                  | Lambda                                                       |

AWS [calls Lambda a natural fit](https://aws.amazon.com/blogs/architecture/mcp-went-stateless-is-your-aws-mcp-server-deployment-well-architected) for the July 2026 version, because every request stands alone. The [Lambda Web Adapter](https://aws.github.io/aws-lambda-web-adapter) runs an existing web server there without changing it. We have not tested Core MCP with it yet, so try it with your own tools first.

## Keep a store for older clients

A July 2026 client can call any copy. An older client opens a session, and the next request may reach a different copy or a new Lambda instance. Give every copy the same [session store](./stateless-servers.md#share-the-sessions), for example on DynamoDB, and keep it until the last older client is gone.

## With AgentCore Gateway

Amazon Bedrock AgentCore Gateway gives agents one managed address for many tools. Core MCP can be one of the servers behind it. As of December 2026, AWS documents these limits:

| Topic             | What AWS documents                                                                                                                                                                 |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Versions          | [2025-03-26 and later](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/gateway-target-MCPservers.html), on both sides of the gateway                                 |
| July 2026 clients | [You turn the version on](https://aws.amazon.com/blogs/machine-learning/how-agentcore-gateway-supports-the-mcp-2026-07-28-spec/) for each gateway                                  |
| Questions         | A tool that asks something in the July 2026 way [can't reach a 2025 client](https://aws.amazon.com/blogs/machine-learning/how-agentcore-gateway-supports-the-mcp-2026-07-28-spec/) |

:::tip[Which one to choose]

Pick AgentCore Gateway when you want AWS to run the gateway and its access rules. [Build your own](./build-a-gateway.md) when you need to reach tools on the oldest version, pass questions between versions, or write your rules in code.

:::
