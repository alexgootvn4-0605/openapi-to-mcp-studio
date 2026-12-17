/**
 * 1-click live OpenAPI 3.x presets for Stripe, GitHub, Shopify, and YAML showcase.
 */

export const PRESETS = {
  stripe: {
    label: "Stripe Payments API",
    badge: "OpenAPI 3.0 JSON",
    specText: JSON.stringify({
      openapi: "3.0.3",
      info: {
        title: "Stripe Payments API",
        version: "2025-02-24",
        description: "Core Stripe PaymentIntents, Customers, Refunds, and Balance endpoints."
      },
      servers: [{ url: "https://api.stripe.com" }],
      components: {
        securitySchemes: {
          bearerAuth: { type: "http", scheme: "bearer" }
        },
        schemas: {
          PaymentIntentCreate: {
            type: "object",
            required: ["amount", "currency"],
            properties: {
              amount: { type: "integer", description: "Amount in smallest currency unit (e.g. 2000 for $20.00)" },
              currency: { type: "string", description: "Three-letter ISO currency code (e.g. usd)" },
              customer: { type: "string", description: "Optional Stripe Customer ID (cus_...)" },
              description: { type: "string", description: "Arbitrary string attached to the object" }
            }
          }
        }
      },
      paths: {
        "/v1/payment_intents": {
          post: {
            operationId: "createPaymentIntent",
            summary: "Create a PaymentIntent",
            tags: ["PaymentIntents"],
            requestBody: {
              required: true,
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/PaymentIntentCreate" }
                }
              }
            }
          }
        },
        "/v1/payment_intents/{intent}": {
          get: {
            operationId: "retrievePaymentIntent",
            summary: "Retrieve a PaymentIntent",
            tags: ["PaymentIntents"],
            parameters: [
              { name: "intent", in: "path", required: true, schema: { type: "string" }, description: "PaymentIntent ID (pi_...)" }
            ]
          }
        },
        "/v1/customers": {
          post: {
            operationId: "createCustomer",
            summary: "Create a Customer",
            tags: ["Customers"],
            requestBody: {
              required: true,
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: ["email"],
                    properties: {
                      email: { type: "string", description: "Customer email address" },
                      name: { type: "string", description: "Customer full name" },
                      description: { type: "string", description: "Internal customer note" }
                    }
                  }
                }
              }
            }
          }
        },
        "/v1/customers/{customer}": {
          get: {
            operationId: "retrieveCustomer",
            summary: "Retrieve a Customer",
            tags: ["Customers"],
            parameters: [
              { name: "customer", in: "path", required: true, schema: { type: "string" }, description: "Customer ID (cus_...)" }
            ]
          }
        },
        "/v1/refunds": {
          post: {
            operationId: "createRefund",
            summary: "Create a Refund",
            tags: ["Refunds"],
            requestBody: {
              required: true,
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: ["payment_intent"],
                    properties: {
                      payment_intent: { type: "string", description: "PaymentIntent ID to refund" },
                      amount: { type: "integer", description: "Partial refund amount in cents" },
                      reason: { type: "string", enum: ["duplicate", "fraudulent", "requested_by_customer"], description: "Refund reason" }
                    }
                  }
                }
              }
            }
          }
        },
        "/v1/balance": {
          get: {
            operationId: "retrieveBalance",
            summary: "Retrieve Account Balance",
            tags: ["Balance"]
          }
        }
      }
    }, null, 2)
  },

  github: {
    label: "GitHub REST API",
    badge: "OpenAPI 3.1 JSON",
    specText: JSON.stringify({
      openapi: "3.1.0",
      info: {
        title: "GitHub REST API",
        version: "2022-11-28",
        description: "Repositories, Issues, Pull Requests, Code Search, and Repository Dispatch."
      },
      servers: [{ url: "https://api.github.com" }],
      components: {
        securitySchemes: {
          githubToken: { type: "http", scheme: "bearer" }
        }
      },
      paths: {
        "/repos/{owner}/{repo}": {
          get: {
            operationId: "getRepository",
            summary: "Get repository metadata",
            tags: ["Repositories"],
            parameters: [
              { name: "owner", in: "path", required: true, schema: { type: "string" }, description: "Repository owner" },
              { name: "repo", in: "path", required: true, schema: { type: "string" }, description: "Repository name" }
            ]
          }
        },
        "/repos/{owner}/{repo}/issues": {
          get: {
            operationId: "listRepoIssues",
            summary: "List repository issues",
            tags: ["Issues"],
            parameters: [
              { name: "owner", in: "path", required: true, schema: { type: "string" }, description: "Repository owner" },
              { name: "repo", in: "path", required: true, schema: { type: "string" }, description: "Repository name" },
              { name: "state", in: "query", required: false, schema: { type: "string", enum: ["open", "closed", "all"] }, description: "Issue state filter" },
              { name: "per_page", in: "query", required: false, schema: { type: "integer" }, description: "Results per page (max 100)" }
            ]
          },
          post: {
            operationId: "createIssue",
            summary: "Create a repository issue",
            tags: ["Issues"],
            parameters: [
              { name: "owner", in: "path", required: true, schema: { type: "string" }, description: "Repository owner" },
              { name: "repo", in: "path", required: true, schema: { type: "string" }, description: "Repository name" }
            ],
            requestBody: {
              required: true,
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: ["title"],
                    properties: {
                      title: { type: "string", description: "Issue title" },
                      body: { type: "string", description: "Markdown issue body" },
                      labels: { type: "array", items: { type: "string" }, description: "Label names" }
                    }
                  }
                }
              }
            }
          }
        },
        "/repos/{owner}/{repo}/pulls": {
          get: {
            operationId: "listPullRequests",
            summary: "List pull requests",
            tags: ["Pulls"],
            parameters: [
              { name: "owner", in: "path", required: true, schema: { type: "string" }, description: "Repository owner" },
              { name: "repo", in: "path", required: true, schema: { type: "string" }, description: "Repository name" },
              { name: "state", in: "query", required: false, schema: { type: "string", enum: ["open", "closed", "all"] }, description: "PR state" }
            ]
          }
        },
        "/search/code": {
          get: {
            operationId: "searchCode",
            summary: "Search code across repositories",
            tags: ["Search"],
            parameters: [
              { name: "q", in: "query", required: true, schema: { type: "string" }, description: "GitHub code search query" },
              { name: "per_page", in: "query", required: false, schema: { type: "integer" }, description: "Results per page" }
            ]
          }
        },
        "/repos/{owner}/{repo}/dispatches": {
          post: {
            operationId: "createDispatchEvent",
            summary: "Trigger repository_dispatch workflow",
            tags: ["Actions"],
            parameters: [
              { name: "owner", in: "path", required: true, schema: { type: "string" }, description: "Repository owner" },
              { name: "repo", in: "path", required: true, schema: { type: "string" }, description: "Repository name" }
            ],
            requestBody: {
              required: true,
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: ["event_type"],
                    properties: {
                      event_type: { type: "string", description: "Custom webhook event name" },
                      client_payload: { type: "object", description: "Arbitrary JSON payload" }
                    }
                  }
                }
              }
            }
          }
        }
      }
    }, null, 2)
  },

  shopify: {
    label: "Shopify Admin/Storefront API",
    badge: "OpenAPI 3.0 JSON",
    specText: JSON.stringify({
      openapi: "3.0.3",
      info: {
        title: "Shopify Admin Storefront API",
        version: "2025-01",
        description: "Shopify Admin REST & Storefront catalog, orders, inventory, and customer search."
      },
      servers: [
        {
          url: "https://{shop}.myshopify.com/admin/api/2025-01",
          variables: { shop: { default: "demo-store" } }
        }
      ],
      components: {
        securitySchemes: {
          shopifyAccessToken: {
            type: "apiKey",
            in: "header",
            name: "X-Shopify-Access-Token"
          }
        }
      },
      paths: {
        "/products.json": {
          get: {
            operationId: "listProducts",
            summary: "List store products",
            tags: ["Products"],
            parameters: [
              { name: "limit", in: "query", required: false, schema: { type: "integer" }, description: "Max products to return (1-250)" },
              { name: "status", in: "query", required: false, schema: { type: "string", enum: ["active", "archived", "draft"] }, description: "Product status" }
            ]
          },
          post: {
            operationId: "createProduct",
            summary: "Create a new product",
            tags: ["Products"],
            requestBody: {
              required: true,
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: ["title"],
                    properties: {
                      title: { type: "string", description: "Product title" },
                      body_html: { type: "string", description: "HTML product description" },
                      vendor: { type: "string", description: "Vendor name" },
                      product_type: { type: "string", description: "Catalog category" }
                    }
                  }
                }
              }
            }
          }
        },
        "/orders.json": {
          get: {
            operationId: "listOrders",
            summary: "List store orders",
            tags: ["Orders"],
            parameters: [
              { name: "status", in: "query", required: false, schema: { type: "string", enum: ["open", "closed", "cancelled", "any"] }, description: "Order status filter" },
              { name: "limit", in: "query", required: false, schema: { type: "integer" }, description: "Max orders to return" }
            ]
          }
        },
        "/orders/{order_id}.json": {
          get: {
            operationId: "getOrder",
            summary: "Get order details by ID",
            tags: ["Orders"],
            parameters: [
              { name: "order_id", in: "path", required: true, schema: { type: "string" }, description: "Shopify numeric order ID" }
            ]
          }
        },
        "/inventory_levels/set.json": {
          post: {
            operationId: "setInventoryLevel",
            summary: "Set inventory level for a location",
            tags: ["Inventory"],
            requestBody: {
              required: true,
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: ["location_id", "inventory_item_id", "available"],
                    properties: {
                      location_id: { type: "integer", description: "Shopify location ID" },
                      inventory_item_id: { type: "integer", description: "Inventory item ID" },
                      available: { type: "integer", description: "New available unit count" }
                    }
                  }
                }
              }
            }
          }
        },
        "/customers/search.json": {
          get: {
            operationId: "searchCustomers",
            summary: "Search customers by query",
            tags: ["Customers"],
            parameters: [
              { name: "query", in: "query", required: true, schema: { type: "string" }, description: "Customer search query (e.g. email:alex@example.com)" }
            ]
          }
        }
      }
    }, null, 2)
  },

  yamlSample: {
    label: "YAML Spec Demo",
    badge: "OpenAPI 3.0 YAML",
    specText: `openapi: 3.0.3
info:
  title: SaaS Billing Microservice
  version: 1.2.0
  description: Minimal YAML OpenAPI 3.x specification demo
servers:
  - url: https://billing.example.com/v1
components:
  securitySchemes:
    bearerAuth:
      type: http
      scheme: bearer
paths:
  /invoices:
    get:
      operationId: listInvoices
      summary: List customer invoices
      parameters:
        - name: status
          in: query
          required: false
          description: Filter by invoice status
          schema:
            type: string
            enum: [draft, open, paid]
        - name: limit
          in: query
          required: false
          description: Maximum items to return
          schema:
            type: integer
    post:
      operationId: createInvoice
      summary: Create a new invoice
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [customer_id, amount_cents]
              properties:
                customer_id:
                  type: string
                  description: Target customer identifier
                amount_cents:
                  type: integer
                  description: Total invoice amount in cents
                auto_send:
                  type: boolean
                  description: Immediately email invoice to customer
  /invoices/{invoice_id}:
    get:
      operationId: getInvoice
      summary: Fetch single invoice by ID
      parameters:
        - name: invoice_id
          in: path
          required: true
          description: Unique invoice ID
          schema:
            type: string
  /subscriptions/{sub_id}/cancel:
    post:
      operationId: cancelSubscription
      summary: Cancel active subscription
      parameters:
        - name: sub_id
          in: path
          required: true
          description: Subscription ID
          schema:
            type: string
`
  }
};
