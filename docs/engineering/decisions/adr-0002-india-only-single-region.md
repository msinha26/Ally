# ADR-0002 — India-only single region, including the web tier

- **Status:** Accepted
- **Date:** 2026-12-01
- **Deciders:** Engineering, Legal
- **Supersedes / superseded by:** —

## Context

**PRD 9.1** states as a hard constraint: "All personal data, IDs and chats stored on servers in India."
**PRD 9.5** maps the product to India's DPDP rules. **PRD 10.1** adds that only the text needed for one
request goes to the model provider, that the provider keeps nothing and trains on nothing, and that
everything stored stays in India.

The convenient default for a Next.js app is a global edge platform. That default places session data, and
therefore personal data, on servers outside India. It also makes the storage location of any incidental
cache a vendor implementation detail rather than something the team controls.

## Decision

**Everything runs in a single AWS region in India, `ap-south-1` (Mumbai).** That includes the Next.js web
tier, which is deployed as a container rather than to a global edge platform.

| Component | Placement |
| --- | --- |
| Next.js web app | Container in ap-south-1 |
| NestJS app server | Container in ap-south-1 |
| PostgreSQL, with pgvector and PostGIS | RDS in ap-south-1 |
| Redis, cache and queues | ElastiCache in ap-south-1 |
| Object storage for ID images and audio | S3 bucket in ap-south-1, encrypted, no public access |
| Langfuse AI observability | Self-hosted in ap-south-1 |
| Backups and disaster recovery | Within India only |

Two categories of egress are permitted, because the PRD explicitly contemplates them:

- **Model and speech-to-text calls**, carrying only the text or audio needed for one request, to providers
  contractually bound to retain nothing and train on nothing. Where a provider offers an India inference
  region, use it.
- **Tool calls** to Google Places, Maps, Geocoding and Calendar, the web search provider, WhatsApp and the
  email provider, carrying the minimum each needs.

Nothing else leaves the region. In particular: no third-party browser analytics SDK, no error-tracking
service that would receive request bodies, and no global CDN caching of authenticated responses.

## Consequences

**Good.** The residency constraint is satisfied by construction rather than by review. The DPDP mapping
has a single clear answer to "where is the data". Egress is a short, enumerable list that can be tested
and alerted on.

**Bad.** No edge acceleration, so first-byte latency for users outside India is worse. That is acceptable:
Ally's users are, by definition, living in the city they are settling into. Single-region means
region-level failure is an outage; the mitigation is multi-availability-zone within ap-south-1, not
multi-region. Analytics must be server-side, which is more work than dropping in a script tag.

**Accepted risk.** The 99.5% uptime target in PRD 9.3 must be met inside one region. Multi-AZ RDS and at
least two AZs for the containers are therefore not optional.

## Enforcement

Not a convention, a control:

- Infrastructure-as-code pins the region; a resource declared in another region fails the plan.
- An allowlist of egress hostnames at the network layer. An unlisted host is a deploy-time failure, not a
  runtime surprise.
- `data-residency-lld.md` records the full mapping from DPDP obligation to mechanism, and is reviewed by
  Legal before launch, as PRD 5.7 requires.
