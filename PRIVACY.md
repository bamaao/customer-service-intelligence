# Privacy Policy

**Customer Service Intelligence**  
Last updated: 23 December 2026

This policy describes how the Customer Service Intelligence Forge app handles data when a site administrator installs it on an Atlassian Cloud site.

The app helps support teams investigate customer tickets. It reads Jira, Jira Service Management, and, when connected, Confluence. It stores investigation records and a compiled knowledge base for that installation. It does not sell personal data.

## Who is responsible

The Atlassian site administrator decides to install the app and which Jira projects it may pull. Users of that site remain subject to the site’s own Atlassian permissions and policies.

The app developer operates the Forge app and the optional Cloudflare services used for embeddings, vector search, and language-model calls. Questions about this policy can be opened at:

https://github.com/bamaao/customer-service-intelligence/issues

## Data the app reads

When a signed-in user opens the app, reads use that user’s Atlassian permissions (`asUser`). The app can read only what that user is already allowed to see.

From Jira and Jira Service Management, the app may read:

- issue key, summary, description, status, priority, type, and project
- reporter and assignee display names and account IDs
- customer organization name and ID, when the organization field is present
- comments
- attachment metadata: ID, file name, media type, and size

The app does not copy Jira attachment file bodies into the knowledge base.

From Confluence, when the app is installed on Confluence and the user has access, the app may search pages and, after a user chooses a page, read that page title and body.

Users may also upload or paste source text, including PDF text extracted for knowledge compile.

A read-only Rovo agent, CSI Reader, can read a ticket, read a saved problem, and search the compiled wiki. It cannot confirm a root cause or write to Jira, Confluence, or Bitbucket.

When a Jira issue is created, the app may record intake fields from that event so a problem investigation can be opened. Those background reads use the app’s own installation identity.

## Data the app stores

For each installation, the app stores data in Atlassian Forge storage for that site:

- **Forge SQL:** problems, tickets linked to a problem, evidence, hypotheses, solutions, tasks, audit records, governance settings, and the wiki keyword and link indexes
- **Forge Object Store:** uploaded and fetched source text, compiled wiki pages, schema, lint reports, and related knowledge files

Investigation records can include ticket text, customer organization, evidence summaries, and names of people who confirmed a cause or approved an action.

The Admin page can set a retention window. A value of `0` keeps derived lint reports. A value greater than `0` deletes lint reports older than that window. Problem records are not deleted by that window.

## Data sent outside Atlassian

If Cloudflare credentials are configured for the app environment, the app sends text to Cloudflare:

- page and query text to Cloudflare Workers AI `@cf/baai/bge-m3` to create embeddings
- embedding vectors and page identifiers to the Cloudflare Vectorize index `csi-wiki`
- source text, related wiki excerpts, search hits, and audit samples to Cloudflare Workers AI `@cf/meta/llama-3.3-70b-instruct-fp8-fast` for knowledge compile, query routing, and lint

If Cloudflare credentials are absent and a Gemini API key is configured, the app may send text to Google `gemini-embedding-2` for embeddings instead.

If neither embedding nor model credentials are configured, the app does not call those external model services. Keyword search and rule-based compile can still run on data already stored in Forge.

Cloudflare Vectorize stores vectors and metadata such as page ID and section heading. The original page text remains in Forge storage.

Bitbucket change search is present in the code. This app installation does not declare Bitbucket workspace scopes, so that search stays unused unless those permissions are later added.

## Writes back to Atlassian

The app writes to Jira or Confluence only after a person requests and approves the action, except for storing the app’s own investigation and knowledge records. Approved writes can include:

- an internal Jira Service Management note
- a public customer reply
- creation of a Jira Bug
- a Confluence knowledge draft

The app records the resulting comment or issue ID. It does not treat a model suggestion as a confirmed root cause.

## Permissions and visibility

Search results, wiki pages, and investigation views are filtered by the current user’s access to the underlying Jira and Confluence sources. A derived wiki page is withheld when a restricted source on that page is not visible to the current user.

The app does not build a knowledge index that bypasses source-system permissions.

## Sharing

The app does not sell personal data and does not use site content for advertising.

Data is shared only as needed to run the app:

- with Atlassian, as the host of Jira, Confluence, and Forge storage
- with Cloudflare, and optionally Google, when those model or vector services are configured
- with a site user, according to that user’s Atlassian permissions

## Security

Forge environment secrets such as the Cloudflare API token are stored as encrypted Forge variables. App pages call Forge resolvers; they do not receive those secrets.

No method of transmission or storage is completely secure. Site administrators should install the app only on sites where this processing is acceptable.

## Retention and deletion

A site administrator can uninstall the app from the Atlassian site. After uninstall, the app no longer reads that site. Remaining app storage is held in the Forge installation for that site and is subject to Atlassian’s Forge storage handling.

To ask about data stored by this app, contact the site administrator first, then open an issue at the GitHub address above.

## Children

The app is intended for workplace support teams. It is not directed at children.

## Changes

If this policy changes, the updated text will be published at this same file path, with a new “Last updated” date.

## Contact

Customer Service Intelligence  
https://github.com/bamaao/customer-service-intelligence/issues
