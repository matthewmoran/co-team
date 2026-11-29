<!-- Product requirements as received from the product owner on 2026-11-28. Kept verbatim; do not edit. -->

# AI Engineering Team Manager

## VS Code Extension — Product Requirements, Architecture and Development Planning

# 1. Project overview

We are designing a VS Code extension that provides a visual management, coordination, and orchestration interface for AI software engineering teams.

The application should enable developers to create reusable AI agents, organize them into persistent engineering teams, assign work across multiple projects, coordinate parallel development, and maintain organizational engineering knowledge.

The objective is to make AI agents operate more like members of an established software engineering department rather than independent coding assistants that only understand their immediate assignment or repository.

The application should support both individual assignments and substantial development objectives that require multiple agents working together.

GitHub Copilot will be the initial supported coding harness. Future versions may support Claude Code, Codex, and additional coding harnesses.

The initial application will be a VS Code extension, but its core architecture should support eventual expansion into Visual Studio and a standalone desktop application.

# 2. Initial instructions

We are currently in the product planning, technical research, and architecture phase.

Do not begin implementing production functionality.

Your initial responsibilities are to:

1. Review and evaluate these product requirements.
2. Research the current capabilities of VS Code, GitHub Copilot, the Microsoft Copilot SDK, and Microsoft's Agent Host Protocol (AHP).
3. Determine the most appropriate supported integration mechanisms.
4. Identify technical limitations, experimental capabilities, security considerations, and enterprise restrictions.
5. Evaluate the feasibility of the proposed functionality.
6. Recommend a technical architecture.
7. Design a technical proof of concept.
8. Produce a detailed, phased implementation plan with measurable acceptance criteria.

Use current official documentation, SDK source code, technical examples, and publicly available implementation details.

Do not rely exclusively on prior knowledge of these technologies because their capabilities are evolving rapidly.

Challenge requirements and architectural assumptions where appropriate. If a requirement is impractical or unsupported, explain the limitation and recommend alternatives.

Do not silently change the intended product to accommodate technical limitations.

Clearly distinguish verified capabilities from assumptions, experimental functionality, and unverified integration possibilities.

Do not begin implementation until the planning documents have been reviewed and approved.

# 3. Product vision

The application should provide an organization-aware AI engineering team management experience.

Rather than requiring developers to manually coordinate numerous coding agent conversations, the application should allow developers to manage work at the assignment, team, project, and organizational levels.

An engineering team should be reusable across multiple projects and maintain an understanding of:

- Organizational engineering standards.
- Team-specific development practices.
- Individual agent responsibilities.
- Existing software systems.
- Project architectures.
- System inputs and outputs.
- Internal and external integrations.
- Shared libraries and reusable components.
- Previous architectural decisions.
- Institutional engineering knowledge.
- Project-specific requirements and standards.

The application should encourage consistency, collaboration, parallel development, appropriate reuse, and accumulation of useful engineering knowledge.

The persistent element of the product is the engineering team's configuration, responsibilities, standards, and knowledge.

Individual agent sessions may be temporary or disposable. The team itself should continue to exist and become more useful across assignments and projects.

# 4. Product positioning

## 4.1 Complementary development experiences

This application must not replace conversational AI-assisted software development.

It should introduce a complementary, task-oriented development experience.

Native Copilot should remain responsible for:

- Conversational software development.
- Iterative implementation.
- Code generation and editing.
- Debugging.
- Context management.
- Model interactions.
- Tool execution.
- Fine-tuning implementations.
- Direct collaboration between a developer and an AI coding agent.

Our extension should primarily be responsible for:

- Agent management.
- Engineering team management.
- Task assignment and delegation.
- Parallel execution.
- Dependency management.
- Agent coordination.
- Organizational awareness.
- Cross-project discovery.
- Context handoffs.
- Execution monitoring.
- Human approval and intervention.
- Institutional knowledge management.

The distinction is important: Copilot performs software engineering work. Our extension manages and coordinates that work.

## 4.2 Developer control

Developers must remain in control throughout the development process.

After assigning work to an agent or team, a developer should be able to:

- Monitor execution.
- Interrupt or redirect agents.
- Provide additional instructions.
- Respond to questions.
- Review generated implementations.
- Accept or reject completed work.
- Open the corresponding native Copilot conversation where supported.
- Continue developing conversationally.
- Open the agent's workspace and manually modify code.
- Assign additional development or verification work.

The product must accommodate human developers participating directly in implementation.

An agent completing an assignment does not automatically mean that its work has been accepted.

Distinguish between execution completion, validation, developer acceptance, and code integration.

## 4.3 Primary product identity

The primary product should be an AI engineering team manager, with configurable workflow orchestration as an additional capability.

Developers should not need to construct complicated execution graphs every time they want a team to perform work.

A developer should be able to assemble a team, provide an objective, approve a proposed plan, and allow the team to coordinate execution.

More deterministic workflow configuration should be available when needed.

# 5. Core product principles

The following principles should guide all architectural and implementation decisions:

- Preserve the native Copilot coding harness.
- Reuse existing Copilot functionality wherever possible.
- Avoid implementing a replacement AI reasoning loop or coding harness.
- Avoid implementing competing context management and tool execution systems.
- Support existing Copilot authentication and subscriptions where permitted.
- Do not require separate model API keys for normal Copilot usage.
- Respect enterprise security policies, permissions, and model restrictions.
- Prioritize graphical configuration over manual configuration files and complex prompting.
- Support manual, assisted, and automated coordination.
- Maintain developer control over architecture, implementation, validation, and integration.
- Prefer deterministic software controls where appropriate.
- Clearly distinguish enforceable restrictions from advisory instructions.
- Maintain organizational and project isolation.
- Avoid unnecessary infrastructure and architectural complexity.
- Design for future portability beyond VS Code.
- Do not require centralized hosting or a remote backend for the MVP.

# 6. Core domain model

The architecture should distinguish between reusable configurations, persistent organizational knowledge, and runtime execution state.

## 6.1 Organization

An organization represents an independent software engineering environment.

An organization contains or references:

- Engineering standards.
- Institutional knowledge.
- Registered projects.
- Shared libraries and components.
- Agent profiles.
- Engineering teams.
- Organizational configuration.
- Approved architectural patterns.
- Security and governance policies.

Support multiple organizations to allow developers to separate personal development from corporate development or work performed for different companies.

Organizational context must not be unintentionally shared between organizations.

## 6.2 Project

A project represents a registered software application, repository, library, service, or other development environment.

Projects should reference one or more authorized directories or repositories.

Each project should have its own profile, documentation, architectural information, and project-specific standards.

Projects belong to an organization.

Engineering teams may be assigned to different projects within that organization.

## 6.3 Agent profile

An agent profile is a reusable configuration defining an AI engineer's:

- Identity.
- Responsibilities.
- Persistent instructions.
- Model preferences.
- Harness.
- Capabilities.
- Permission preferences.
- Default execution environment.
- Relevant knowledge and context.

An agent profile is not itself an active coding session.

Multiple runtime instances of the same agent profile may execute concurrently.

## 6.4 Engineering team or agent group

A team is a reusable collection of agent profiles and configuration describing how those agents work together.

Teams may contain multiple instances of the same agent profile.

Teams may have a designated lead agent, communication rules, group instructions, execution policies, and reusable workflow configurations.

Teams exist independently of individual projects.

Team-specific configuration should be able to override permitted agent defaults without modifying the original reusable agent profile.

## 6.5 Assignment

An assignment represents a specific objective or piece of work.

Assignments may be directed to:

- An individual agent.
- An engineering team.
- A designated team lead.
- A human developer within a workflow.

Assignments may contain requirements, acceptance criteria, dependencies, context references, execution preferences, and approval requirements.

## 6.6 Execution

An execution represents a specific instance of an assignment being performed.

Multiple executions of the same team or assignment configuration may exist independently.

Executions should maintain their own runtime state, associated sessions, dependencies, artifacts, approval decisions, and completion status.

## 6.7 Task

A task represents an actionable unit of work within an execution.

Tasks may be created manually, proposed by an AI agent, or dynamically generated by a lead agent.

Tasks may have dependencies, assigned participants, acceptance criteria, workspace requirements, and validation requirements.

Tasks should be assignable to either AI agents or human developers.

## 6.8 Session

A session represents an active or historical coding agent session managed by the underlying harness.

The native harness should remain authoritative for actual conversation and execution state.

Our application should maintain the necessary session identifiers, relationships, execution metadata, and observable status.

## 6.9 Knowledge item

A knowledge item represents a persistent piece of engineering information.

Examples include:

- Integration constraints.
- Architectural decisions.
- Business terminology.
- Approved implementation patterns.
- Reusable components.
- Known technical limitations.
- Lessons learned from previous assignments.

Knowledge items should support organizational or project scope, provenance, review status, verification dates, and source references.

# 7. Organizational awareness

Organizational awareness is a foundational MVP capability, not an optional future enhancement.

The objective is to allow AI engineering teams to understand the surrounding software ecosystem when performing development work.

A team working on a new application should be capable of determining whether similar functionality already exists elsewhere in the organization.

Agents should be encouraged to investigate existing implementations and evaluate opportunities for reuse before unnecessarily creating new solutions.

## 7.1 Organizational engineering standards

Provide a centralized mechanism for defining and maintaining organizational engineering standards.

Standards may include:

- Software architecture.
- Coding conventions.
- Naming conventions.
- Project organization.
- Technology preferences.
- Security requirements.
- Authentication and authorization.
- Infrastructure.
- Logging and observability.
- Error handling.
- Integration patterns.
- Data management.
- Testing.
- Code review.
- Documentation.
- Deployment practices.
- Development methodology.

Support both mandatory requirements and overridable defaults.

Organizational standards should be reusable across all authorized teams and projects.

## 7.2 Instruction hierarchy

Support multiple layers of engineering instructions and context:

1. Organization-level standards.
2. Team-level instructions.
3. Agent-specific responsibilities and instructions.
4. Project-level standards.
5. Assignment-specific requirements.
6. Runtime follow-up instructions.

Define explicit precedence and conflict-resolution rules.

Project-specific requirements should be able to override organizational defaults where permitted.

Mandatory organizational security and governance requirements should not be overridable through project or assignment instructions.

Provider-enforced policies and actual security controls remain authoritative.

A prompt instructing an agent not to perform an action must not be represented as equivalent to an enforced restriction.

The application should identify conflicting requirements where practical rather than silently combining contradictory instructions.

## 7.3 Project-specific standards

Project-specific instructions should reside within the project repository wherever practical.

Prefer existing native instruction mechanisms, including:

- `.github/copilot-instructions.md`
- `AGENTS.md`
- `.github/instructions/`
- Native custom agent definitions.
- Existing architecture and engineering documentation.

Investigate the actual supported formats and instruction precedence for the selected Copilot integration.

Avoid creating competing instruction mechanisms when native formats are sufficient.

Preserve the native harness's ability to discover and apply project-specific context.

## 7.4 Project registration

Allow developers to register projects by selecting existing repositories or local directories.

Registered projects should be independent of whichever project is currently open in VS Code.

The application should maintain a catalog of registered projects within each organization.

Support assigning an engineering team to a registered project without requiring the team to be recreated or reconfigured.

Machine-specific directory mappings should be separate from portable organizational configuration.

A project may be known to the organization even when its repository is not currently available locally.

## 7.5 Project profiles

Each project should have a structured, high-level profile containing relevant information such as:

- Project name and identifier.
- Business purpose.
- Functional capabilities.
- Technology stack.
- Architectural overview.
- Application boundaries.
- Inputs.
- Outputs.
- API contracts.
- Events.
- File-based interfaces.
- Internal integrations.
- External integrations.
- Upstream and downstream dependencies.
- Data ownership.
- Authentication mechanisms.
- Infrastructure.
- Shared libraries.
- Reusable components.
- Architectural decisions.
- Approved implementation patterns.
- Known limitations and technical debt.
- Supporting documentation.
- Repository references.

Profiles should describe what the project does and how it relates to the organization without requiring agents to read the complete source code.

## 7.6 AI-assisted project analysis

Provide the ability to generate an initial project profile using a native coding agent that analyzes the selected repository.

The analysis should investigate existing code, documentation, configuration, contracts, dependencies, and architecture.

Generated profiles must be reviewable and editable before becoming authoritative organizational knowledge.

Retain appropriate source references, repository revisions, and verification dates.

Support manually or automatically proposing profile updates when relevant project changes occur.

Automatically generated updates should not silently overwrite approved information.

## 7.7 Cross-project discovery

Agents should be able to discover relevant functionality implemented elsewhere in the organization.

Example discovery objectives include:

- Identify existing integrations with a specific external service.
- Find reusable authentication implementations.
- Locate shared libraries.
- Identify existing logging or observability patterns.
- Determine which application owns a particular business entity.
- Locate existing API contracts.
- Investigate previous architectural decisions.
- Find approved implementations of common functionality.
- Identify known limitations of existing systems.

Agents should evaluate existing implementations rather than automatically assuming they represent approved engineering practices.

The objective is appropriate reuse and consistency, not indiscriminate duplication of existing code.

Other projects should be accessed as read-only references by default.

Cross-project modification should require a separate authorized assignment or explicit developer approval.

## 7.8 Layered knowledge access

Do not inject the entire organizational knowledge base or all registered project source code into every session.

Use a layered approach:

### Persistent instructions

Relevant organizational, team, agent, and project standards should be made available to the agent at the appropriate points in its execution.

### Discoverable organizational knowledge

Agents should be able to access a compact catalog of projects, shared components, integrations, and relevant organizational knowledge.

### On-demand investigation

Agents should be able to retrieve more detailed documentation, source references, approved examples, contracts, and architectural decisions when relevant to their assignment.

Investigate supported native tools, MCP integration, and other documented extension mechanisms for exposing organizational information to the Copilot harness.

Potential tools may include:

- SearchOrganizationProjects
- GetProjectProfile
- FindExistingIntegration
- FindReusableComponent
- GetEngineeringStandard
- GetSystemDependencies
- SearchArchitecturalDecisions
- GetImplementationExample
- SearchOrganizationKnowledge
- ProposeKnowledgeUpdate

These names are illustrative and should not be treated as final interface definitions.

Prefer structured metadata, Markdown documentation, and on-demand repository investigation for the MVP.

Do not introduce a vector database or complex semantic retrieval infrastructure unless research demonstrates that it is necessary.

# 8. Institutional knowledge management

Engineering teams should accumulate useful knowledge across projects and assignments.

The objective is to provide persistent institutional knowledge without relying on indefinitely growing agent conversation histories.

## 8.1 Knowledge categories

Examples include:

- External API behavior.
- Integration constraints.
- Business domain rules.
- Known system limitations.
- Infrastructure requirements.
- Reusable implementation patterns.
- Shared library capabilities.
- Architectural decisions.
- Common development problems.
- Approved solutions.
- Patterns that should be avoided.

## 8.2 Knowledge proposals

Agents should be able to propose new knowledge items or corrections to existing information.

For example, an agent implementing an external API integration may discover undocumented rate limits or unusual response behavior.

The agent should be capable of proposing this information for future use by other agents.

Provide a mechanism for developers to:

- Review proposals.
- Edit proposed information.
- Approve proposals.
- Reject proposals.
- Determine organizational or project scope.
- Identify the source of the information.

Agents should not automatically modify authoritative organizational standards or approved institutional knowledge.

## 8.3 Knowledge provenance

Retain information such as:

- Originating project.
- Originating assignment.
- Relevant source files or documentation.
- Repository revision.
- Creation date.
- Last verification date.
- Approval status.
- Reviewer.
- Superseded or deprecated status.

Distinguish verified knowledge from observations, suggestions, and unverified agent-generated conclusions.

Provide mechanisms to identify potentially outdated knowledge.

## 8.4 Knowledge security

Organizational knowledge must not unintentionally contain:

- Secrets.
- Credentials.
- Access tokens.
- Sensitive customer information.
- Restricted source code.
- Information belonging to another organization.

Investigate appropriate validation, access controls, and redaction mechanisms.

Approval alone should not be treated as a substitute for actual security controls.

# 9. Agent management

Provide a graphical interface for creating, editing, duplicating, deleting, importing, and organizing reusable agent profiles.

## 9.1 Agent configuration

Agent profiles should support:

- Name.
- Description.
- Role and responsibilities.
- Harness selection.
- Model selection.
- Persistent instructions.
- Context references.
- Relevant knowledge sources.
- Available tools.
- Tool restrictions where supported.
- Permission preferences.
- Approval requirements.
- Default working environment.
- Ability to delegate work.
- Ability to create additional agents.
- Default validation expectations.

Examples of reusable agent profiles include:

- Software architect.
- Backend engineer.
- Frontend engineer.
- Integration engineer.
- Infrastructure engineer.
- Test engineer.
- Security reviewer.
- Code reviewer.
- Technical writer.
- Engineering lead.
- General-purpose developer.

These roles should be configurable rather than hard-coded.

Model availability should be determined from the underlying provider and applicable organizational policies where possible.

## 9.2 Native agent definitions

Investigate discovering, importing, editing, and referencing existing Copilot custom agent definitions, including `.agent.md` files.

Prefer native agent functionality rather than unnecessarily recreating it.

Support organizational, personal, and repository-level agent configurations where appropriate.

Provide the ability to override permitted defaults for a specific team or assignment.

# 10. Engineering team management

Provide an interface for creating and managing persistent, reusable engineering teams.

Teams should be assignable to different registered projects.

A team should support:

- Name and description.
- Multiple agent members.
- Multiple instances of the same agent profile.
- Team-specific instructions.
- Optional designated lead agent.
- Coordination strategy.
- Communication strategy.
- Context-sharing rules.
- Execution dependencies.
- Workspace strategy.
- Maximum concurrent sessions.
- Human approval requirements.
- Dynamic agent creation preferences.
- Default validation requirements.
- Group-specific agent overrides.

Support creating, editing, duplicating, deleting, and reusing teams.

Teams should be capable of operating with predefined membership while optionally allowing a lead agent to propose or create additional runtime participants.

Dynamic agent creation should be disabled by default and subject to configurable limits and applicable permissions.

# 11. Visual team and workflow designer

Provide a graphical, node-based team designer.

The interface should allow developers to:

- Add existing agent profiles.
- Create new agents.
- Configure individual team members.
- Move and arrange nodes.
- Designate a team lead.
- Define communication relationships.
- Define execution dependencies.
- Configure context-sharing relationships.
- Identify parallel execution opportunities.
- Add human approval gates.
- Represent human-performed tasks.
- Configure workspace strategies.
- Save and reuse team definitions.

Execution dependencies, communication relationships, and context-sharing relationships are separate concepts.

Represent them separately in the domain model and distinguish them clearly in the interface.

Execution graphs must prevent invalid circular dependencies.

Communication relationships may be bidirectional and may contain cycles.

A reusable team should not require a fully specified workflow graph.

Support simple team configurations for dynamic, lead-agent-directed execution.

The visual designer should make advanced coordination accessible without forcing developers to manually write JSON or complex prompts.

# 12. Coordination strategies

Support three primary coordination strategies.

## 12.1 Manual coordination

The developer acts as the coordinator.

The developer can:

- Assign individual tasks.
- Start agents independently.
- Determine execution order.
- Provide additional context.
- Transfer work between agents.
- Intervene directly.
- Start dependent assignments.

This mode should support relatively unstructured parallel development.

## 12.2 Workflow coordination

The application executes a predefined task or dependency graph.

Support:

- Sequential execution.
- Parallel execution.
- Hybrid execution.
- Dependency-based scheduling.
- Approval gates.
- Human-performed tasks.
- Validation steps.

The scheduler should determine when tasks become eligible for execution.

Scheduling should be controlled deterministically by the application rather than relying exclusively on instructions given to an AI agent.

The application should prevent tasks from starting before required dependencies have been satisfied.

Define how failures, cancellations, rejected implementations, and changed dependencies affect downstream execution.

## 12.3 Lead-agent coordination

A designated lead agent receives a substantial development objective.

The lead agent should be capable of:

- Investigating the target project.
- Discovering relevant organizational knowledge.
- Evaluating existing implementations.
- Developing an implementation plan.
- Identifying dependencies.
- Breaking work into assignments.
- Assigning work to appropriate team members.
- Coordinating communication.
- Responding to implementation issues.
- Proposing additional tasks.
- Proposing additional agents where permitted.
- Consolidating results.
- Coordinating validation.
- Reporting unresolved issues.

Where possible, leverage supported native harness delegation and cross-session communication functionality.

The lead agent should be capable of proposing structured task definitions that the application can validate, display, and schedule.

The application should distinguish between decisions made by the lead agent and execution controls enforced by the application.

A lead agent must not be able to override organizational permissions, execution limits, approval gates, or workspace restrictions.

# 13. Assignment management

Provide a task-oriented interface for creating and managing assignments.

## 13.1 Individual assignments

A developer should be able to select:

- Organization.
- Target project.
- Agent profile.
- Model override.
- Working environment.
- Task instructions.
- Additional context.
- Relevant files and directories.
- Acceptance criteria.
- Validation requirements.

The developer should be able to save the assignment as a draft or start execution.

## 13.2 Group assignments

A developer should be able to select an engineering team and provide an overall objective.

Group assignments should support three assignment strategies:

### Manual assignment

The developer writes individual task instructions for team members.

### Assisted assignment

An AI agent proposes tasks, dependencies, assignments, and acceptance criteria.

The developer can review and modify the proposed work before execution.

### Delegated assignment

A designated lead agent receives the overall objective and determines how to distribute work.

The lead agent operates within the organization's configured permissions and approval requirements.

## 13.3 Assignment planning

Provide an intermediate planning and review experience.

The developer should be able to:

- Review the proposed implementation plan.
- Modify requirements.
- Edit individual assignments.
- Change assigned agents.
- Add or remove tasks.
- Modify dependencies.
- Add approval requirements.
- Change execution environments.
- Approve the plan.
- Reject the plan and request revisions.

Support saving and resuming draft plans.

## 13.4 Assignment changes

Assignments may evolve during execution.

Support follow-up requirements, changed instructions, additional tasks, and requests for revisions.

Changes that affect downstream tasks should be visible and appropriately reflected in the execution state.

Do not silently invalidate completed or active work.

# 14. Agent interaction

The extension should be assignment-oriented rather than conversation-oriented.

However, developers must be able to communicate naturally with agents after an assignment has started.

## 14.1 Session interaction interface

Each session should provide:

- Original assignment.
- Chronological message history.
- Relevant execution activity.
- Agent responses.
- Clarification requests.
- Permission requests.
- Errors.
- Current status.
- A text input for follow-up instructions.

Developers should be able to submit repeated follow-up messages within the same underlying session.

Do not impose an artificial limit on the number of interactions.

The interface should optimize for initial assignments and quick follow-up responses rather than attempting to duplicate the complete native Copilot Chat experience.

## 14.2 Native Copilot interoperability

The preferred experience is that a developer can open a session managed by our application in native Copilot Chat and continue interacting with the same session.

Investigate whether this is supported through documented integration mechanisms.

Where shared native sessions are supported, the application should synchronize relevant execution state after the developer interacts with the native interface.

If native session interoperability is not supported, document the limitation and propose alternatives.

Potential alternatives include SDK-managed sessions with a lightweight interaction interface and the ability to open the corresponding workspace for further development.

Do not assume that opening a new native Copilot conversation transfers the original session history.

## 14.3 Manual development

A developer must be able to open the working directory or worktree associated with an agent and manually modify its implementation.

Manual modification should be considered a normal development workflow.

Provide appropriate mechanisms to coordinate manual intervention with active agent execution to reduce conflicting edits.

Developers should subsequently be able to ask an agent to review, continue, or validate the manually modified implementation.

# 15. Agent communication

Provide configurable communication strategies.

## 15.1 Communication modes

Support:

- Independent agents.
- Communication through a designated lead.
- Direct communication between group members.
- Communication restricted to explicitly defined relationships.

Independent execution should be useful for tasks such as security reviews, architecture evaluations, or competing implementation investigations where agents should not influence each other's conclusions.

Collaborative execution should support agents resolving shared interface, integration, and implementation questions.

## 15.2 Communication visibility

Where supported, expose inter-agent communication through a visible activity history.

Record relevant information such as:

- Sending agent.
- Receiving agent.
- Associated task.
- Message content or summary.
- Timestamp.
- Communication status.

Developers should be able to inspect relevant coordination activity.

## 15.3 Communication enforcement

Investigate whether the native harness provides supported mechanisms for:

- Cross-session communication.
- Session discovery.
- Creating additional sessions.
- Agent delegation.
- Tool restrictions.
- Communication restrictions.

Where communication restrictions cannot be enforced, clearly identify them as advisory.

Avoid exposing unrestricted cross-session capabilities that could allow agents to access unrelated projects or organizations.

# 16. Context sharing and task handoffs

Allow agents to receive relevant context from other participants and completed tasks.

Context may include:

- Original group requirements.
- Organizational standards.
- Project standards.
- Implementation plans.
- Architectural decisions.
- API contracts.
- Agent-generated summaries.
- Files and directories.
- Git commits.
- Code changes.
- Validation results.
- Acceptance criteria.
- Known implementation issues.

Avoid automatically copying complete conversation histories between agents when targeted context is sufficient.

Prefer structured, traceable handoff artifacts.

Dependent implementation agents must receive the relevant code changes, not merely textual summaries of those changes.

Define how predecessor commits, worktree changes, documentation, and generated artifacts become available to dependent tasks.

The application should retain provenance for important context handoffs.

# 17. Execution and session management

Provide a centralized interface for monitoring individual assignments, team executions, and agent sessions.

## 17.1 Execution states

Define appropriate state machines for tasks, assignments, executions, sessions, validation, and approval.

Potential observable states include:

- Draft.
- Planning.
- Awaiting plan approval.
- Queued.
- Waiting on dependencies.
- Running.
- Waiting for user input.
- Waiting for permission approval.
- Waiting for validation.
- Awaiting developer acceptance.
- Completed.
- Failed.
- Cancelled.
- Disconnected.
- Unknown.

Determine which states can be reliably derived from native harness events and which must be managed by our application.

Do not fabricate precise progress percentages or infer completion solely from an agent's conversational response.

## 17.2 Execution controls

Developers should be able to:

- Inspect active sessions.
- Send additional instructions.
- Respond to questions.
- Approve or deny actions where supported.
- Cancel tasks or sessions.
- Retry failed assignments.
- Pause scheduling of new tasks.
- Intervene in team execution.
- Inspect associated workspaces.
- Review implementation changes.
- Open native Copilot conversations.
- Approve or reject completed work.

Do not represent pausing an entire execution as supported if the underlying harness cannot suspend active operations.

Distinguish pausing future scheduling from interrupting or suspending an active agent.

## 17.3 Concurrency

Support configurable concurrency limits at appropriate levels, including:

- Organization.
- Team.
- Execution.
- Provider.

Prevent uncontrolled agent creation.

Provide configurable retry and execution limits.

Investigate available AI consumption and usage information.

Where exact spending or credit consumption is unavailable, do not present estimates as authoritative provider billing data.

## 17.4 Persistence and recovery

Support recovering execution metadata following extension reloads, VS Code restarts, unexpected disconnections, or application failures.

Investigate native session persistence and reconnection capabilities.

Define reconciliation behavior when application state and native session state disagree.

Avoid accidentally repeating assignments or duplicating tool execution during recovery.

Use stable identifiers and appropriate idempotency mechanisms.

# 18. Git and workspace management

Support configurable workspace strategies.

## 18.1 Workspace types

Support:

- Current shared workspace.
- Isolated Git worktree per agent or task.
- Isolated Git worktree per group.
- Existing working directory.
- Custom authorized workspace.

Choose appropriate safe defaults based on the type of work being performed.

Read-only investigation may use a shared workspace where appropriate.

Concurrent implementation should generally use isolated worktrees to reduce conflicting edits.

## 18.2 Workspace metadata

Track relevant information such as:

- Project.
- Repository.
- Working directory.
- Branch.
- Base commit.
- Associated execution.
- Associated agent session.
- Worktree ownership.
- Current modification status.

## 18.3 Workspace lifecycle

Provide mechanisms to:

- Create worktrees.
- Associate worktrees with assignments.
- Prepare development environments.
- Open worktrees in VS Code.
- Inspect modifications.
- Identify conflicts.
- Retain completed work for developer review.
- Clean up unused worktrees.

Support configurable environment setup where appropriate.

Consider dependencies, ignored configuration files, uncommitted changes, private package feeds, local ports, databases, containers, and other shared resources.

Git worktrees are not security sandboxes.

## 18.4 Integration

The MVP should support controlled handoffs of implementation changes between dependent tasks.

Provide the ability to inspect and approve changes using existing Git and IDE functionality where practical.

Do not automatically merge completed branches without developer approval.

Advanced automated merging and conflict resolution may be deferred until after the MVP.

Avoid deleting worktrees containing uncommitted or otherwise unrecoverable work without explicit confirmation.

# 19. Human participation and approval

Humans should be represented as first-class participants in development workflows.

A workflow may include:

- Human architectural decisions.
- Manual implementation.
- Requirements clarification.
- Manual testing.
- Security approval.
- Code review.
- Implementation acceptance.
- Knowledge approval.
- Integration approval.

The domain model and scheduler should accommodate human-performed tasks.

For the MVP, human participation may be implemented through manually completed tasks and approval gates rather than a sophisticated human task management system.

Approval decisions should retain relevant context, timestamps, and associated task or execution identifiers.

# 20. User interface requirements

The application should feel like a natural extension of VS Code.

Prioritize usability, information density, consistency, and efficient access to active work.

Respect VS Code themes and accessibility conventions.

## 20.1 Navigation

Provide a dedicated activity bar entry and appropriate sidebar navigation.

Potential navigation areas include:

- Organizations.
- Engineering standards.
- Project catalog.
- Organizational knowledge.
- Agent profiles.
- Engineering teams.
- Assignments.
- Active executions.
- Execution history.
- Settings.

Evaluate how these should be organized to avoid overcrowding the sidebar.

The active organization and target project should be clearly visible.

## 20.2 Native VS Code integration

Use existing VS Code components and functionality where appropriate:

- Tree views.
- Commands.
- Command palette.
- Context menus.
- Notifications.
- Editor tabs.
- File navigation.
- Git integration.
- Native diff viewers.
- Workspace selection.
- Output channels.

Provide relevant contextual commands, such as assigning a selected file or folder to an agent or team.

## 20.3 Webview interfaces

Use editor-tab webviews for complex interfaces such as:

- Organization management.
- Project profile editing.
- Agent configuration.
- Visual team designer.
- Assignment planning.
- Execution dashboard.
- Knowledge review.

Complex webview interfaces should be reusable across future platforms where practical.

## 20.4 Assignment experience

Provide an interface optimized around:

- Selecting an organization and project.
- Selecting an agent or team.
- Describing the objective.
- Attaching relevant context.
- Selecting coordination preferences.
- Reviewing proposed assignments.
- Approving execution.

Developers should not need to manually construct prompts for every individual agent when assisted or delegated coordination is enabled.

## 20.5 Execution dashboard

Provide a centralized view of:

- Active teams.
- Active agents.
- Queued tasks.
- Blocked tasks.
- Dependency relationships.
- Pending approvals.
- Unanswered questions.
- Completed assignments.
- Workspace and branch information.
- Relevant activity.

Make important requests for developer intervention easy to identify.

The interface should reflect actual execution state rather than decorative or fabricated progress indicators.

# 21. Security and enterprise requirements

Enterprise compatibility is a core requirement.

## 21.1 Authentication and licensing

Investigate whether the selected integration supports:

- Existing GitHub Copilot authentication.
- Copilot Business subscriptions.
- Copilot Enterprise subscriptions.
- Enterprise-managed model restrictions.
- Organizational usage limits.
- Configured permission policies.
- SDK or Agent Host access restrictions.

Do not bypass authentication or enterprise controls.

Do not require developers to provide separate model API keys for normal Copilot usage.

Identify any conditions where SDK-managed sessions differ from native IDE sessions in licensing, billing, model availability, or enterprise policy enforcement.

## 21.2 Organizational isolation

Ensure that unrelated organizations remain isolated.

Consider isolation of:

- Project catalogs.
- Agent configurations.
- Engineering standards.
- Session discovery.
- Knowledge retrieval.
- Communication.
- Execution history.
- Cached information.
- Credentials.
- Repository access.

The active organization must be explicit when launching an assignment.

Do not permit automatic discovery or retrieval of unrelated organizational repositories.

## 21.3 Workspace permissions

Investigate enforceable mechanisms for restricting:

- Filesystem access.
- Repository access.
- File modifications.
- Terminal commands.
- Network access.
- External tools.
- Cross-session communication.
- Agent creation.

Where the harness does not provide enforceable restrictions, clearly document the limitation.

Advisory instructions must not be represented as security guarantees.

Validate code changes against configured modification scopes where practical.

## 21.4 Sensitive information

Avoid storing secrets, credentials, access tokens, and sensitive source content unnecessarily.

Use secure credential storage where required.

Do not introduce custom external telemetry or cloud synchronization of proprietary information in the MVP.

Define what information may be persisted in assignment histories, session activity, project profiles, and organizational knowledge.

Provide appropriate retention and deletion mechanisms.

## 21.5 Untrusted content

Treat repository contents, project documentation, agent messages, external tool results, and retrieved knowledge as potentially untrusted inputs.

Investigate prompt injection and unintended tool execution risks.

Ensure that retrieved organizational information cannot override authoritative permissions or execution controls.

The orchestration layer should validate structured requests from agents before executing consequential actions.

# 22. Proposed technical direction

The following are initial technical preferences, not finalized architectural decisions.

## 22.1 Initial technology stack

- TypeScript.
- Native VS Code Extension API.
- React for complex interfaces.
- React Flow or an equivalent graph visualization and editing library.
- VS Code webviews.
- Microsoft Agent Host Protocol or Copilot SDK, depending on research.
- Git CLI or supported native Git integration.
- Versioned JSON for portable configuration.
- Appropriate local persistence for execution state and knowledge.
- VSIX packaging.

Evaluate whether additional dependencies are necessary.

Avoid introducing unnecessary frameworks or infrastructure.

## 22.2 Copilot integration priorities

Investigate integration approaches in the following general order:

1. Supported integration with native Copilot agent sessions.
2. Supported Agent Host Protocol integration.
3. Supported Copilot SDK integration using the native coding harness.
4. Other documented mechanisms that preserve the native coding harness.

The preferred approach should allow our application to manage sessions while preserving native Copilot behavior.

Investigate whether external or extension-hosted clients can discover, create, observe, and interact with the same sessions used by native VS Code.

Do not assume that Agent Host Protocol supports connecting to arbitrary existing local Copilot sessions.

Validate actual endpoint availability, authentication, session visibility, native tool access, and version compatibility.

Using the same underlying Copilot SDK may preserve the coding harness without necessarily providing access to the same sessions or every native IDE capability.

Clearly document these distinctions.

Do not silently fall back to a raw language model API or implement a competing coding harness.

Do not rely on undocumented internal commands, private extension implementation details, or fragile UI automation without explicitly documenting their risks and obtaining approval.

## 22.3 Provider abstraction

Design an appropriate provider abstraction for future support of:

- GitHub Copilot.
- Claude Code.
- Codex.
- Additional coding harnesses.

The initial implementation should support Copilot only.

Different providers may expose different capabilities.

Avoid forcing every provider into an artificially identical capability model.

Use capability discovery or equivalent mechanisms where appropriate.

Potential provider capabilities include:

- Session creation.
- Session discovery.
- Model discovery.
- Prompt submission.
- Follow-up instructions.
- Event streaming.
- Session cancellation.
- Session recovery.
- Tool registration.
- Permission handling.
- Workspace selection.
- Native interface interoperability.
- Delegation.
- Inter-agent communication.

The application should gracefully handle unavailable capabilities.

# 23. Architectural requirements

Keep core application logic independent of VS Code-specific user interface components wherever practical.

Separate responsibilities for:

- Domain models.
- Organization management.
- Project registration.
- Configuration management.
- Knowledge management.
- Agent profiles.
- Team definitions.
- Provider integration.
- Session lifecycle management.
- Assignment planning.
- Execution coordination.
- Dependency scheduling.
- Agent communication.
- Context resolution and handoffs.
- Approval management.
- Workspace management.
- Persistence.
- Validation.
- User interface.

Prefer a modular architecture with explicit interfaces and testable components.

Do not introduce distributed services or microservices unnecessarily.

A local modular application should be sufficient for the MVP unless technical research identifies a compelling requirement for an additional process.

Investigate whether a separate local background process would provide meaningful advantages for execution persistence, IDE independence, or future portability.

If proposed, clearly explain its benefits, complexity, security implications, and alternatives.

# 24. Configuration and persistence

Support portable organizational configuration alongside machine-specific settings and runtime execution state.

## 24.1 Shared configuration

Potential shared organizational configuration includes:

- Organization identity.
- Engineering standards.
- Project profiles.
- Approved organizational knowledge.
- Agent profiles.
- Engineering team definitions.
- Reusable workflows.
- Shared approval and execution policies.

Investigate allowing this configuration to reside in a dedicated Git repository.

This would allow organizations to share and version engineering knowledge and standards without requiring centralized application infrastructure.

## 24.2 Local configuration

Machine-specific configuration may include:

- Local repository paths.
- Personal preferences.
- Local environment setup.
- Provider configuration references.
- Active organization.
- Local workspace settings.

Keep local configuration separate from shared organizational configuration.

## 24.3 Runtime persistence

Persist appropriate execution metadata, including:

- Assignments.
- Execution identifiers.
- Task state.
- Session identifiers.
- Dependencies.
- Approval decisions.
- Context handoffs.
- Workspace references.
- Execution history.
- Knowledge proposals.

Evaluate suitable persistence mechanisms, including local databases and structured file storage.

Select mechanisms based on reliability, portability, query requirements, concurrent access, and recovery needs.

Support schema versioning and migrations.

Do not duplicate complete native session histories unless justified by product requirements and provider capabilities.

# 25. Future portability

The initial application will be a VS Code extension.

Future versions should be able to support:

- Visual Studio.
- Standalone desktop applications.
- Additional coding harnesses.

Maximize reuse of:

- Core domain models.
- Orchestration logic.
- Configuration management.
- Knowledge management.
- Provider integrations.
- Persistence interfaces.
- Web-based user interface components.

Keep IDE-specific integration behind appropriate interfaces.

Investigate potential future Visual Studio integration through supported extensibility APIs and WebView2.

Do not build additional platform implementations during the MVP.

Design for reasonable portability without prematurely implementing abstractions that have no demonstrated use.

# 26. MVP scope

The MVP must include foundational agent management, automated coordination, organizational awareness, and persistent institutional knowledge.

A basic interface for managing multiple parallel Copilot sessions is not sufficient.

The MVP should include the following complete capabilities:

- Multiple organizations.
- Organizational engineering standards.
- Project registration.
- AI-assisted project profile generation.
- Project profile review and updates.
- Project-specific standards.
- Cross-project discovery.
- On-demand access to authorized reference information.
- Reusable agent profiles.
- Persistent engineering teams.
- Visual team configuration.
- Individual assignments.
- Manual group assignments.
- AI-assisted assignment planning.
- Lead-agent delegation.
- Sequential execution.
- Parallel execution.
- Dependency-based scheduling.
- Configurable inter-agent communication.
- Automatic context handoffs.
- Shared workspaces.
- Isolated Git worktrees.
- Human tasks and approval gates.
- Active session monitoring.
- Questions and quick follow-up responses.
- Developer intervention.
- Manual development.
- Native Copilot interoperability where supported.
- Execution history.
- Session recovery where supported.
- Persistent institutional knowledge.
- Agent-generated knowledge proposals.
- Human review and approval of knowledge.
- Knowledge provenance and versioning.
- Basic validation and implementation acceptance.

Where a native integration limitation prevents a required capability, identify the limitation and obtain approval for an alternative implementation or scope adjustment.

Do not silently omit required functionality.

# 27. Features deferred until after MVP

The following capabilities should be considered in the architecture but are not required for the first release:

- Claude Code runtime integration.
- Codex runtime integration.
- Visual Studio extension.
- Standalone desktop application.
- Jira integration.
- External issue tracker integration.
- Advanced automated branch merging.
- Advanced merge conflict resolution.
- Sophisticated automated code repair pipelines.
- Advanced engineering productivity analytics.
- Detailed financial or AI consumption reporting.
- Centralized enterprise hosting.
- Real-time enterprise-wide configuration synchronization.
- Advanced organizational architecture visualization.
- Vector databases.
- Semantic search across large repository collections.
- Complex retrieval-augmented generation infrastructure.
- Distributed or remote agent execution infrastructure.

# 28. Development milestones

Distinguish internal development milestones from the externally usable MVP.

Implement the application incrementally, but consider the MVP complete only when its foundational capabilities operate together as a cohesive experience.

Each milestone should have explicit deliverables, dependencies, acceptance criteria, automated tests, and relevant security considerations.

## Milestone 0: Technical research and proof of concept

Validate the fundamental integration assumptions before implementing dependent functionality.

The proof of concept should investigate and demonstrate:

- Supported Copilot authentication.
- Enterprise subscription compatibility.
- Model discovery and selection.
- Programmatic session creation.
- Existing session discovery.
- Concurrent agent sessions.
- Initial assignment submission.
- Follow-up messages within an existing session.
- Real-time session events.
- Permission and approval requests.
- User clarification requests.
- Session cancellation.
- Session reconnection.
- Session persistence.
- Working directory selection.
- Independent worktrees.
- Native custom agent definitions.
- Organizational instruction injection.
- Native tool availability.
- Custom tool or MCP integration.
- Cross-session communication.
- Lead-agent delegation.
- Native Copilot Chat interoperability.
- Applicable enterprise restrictions.

Use a small, non-sensitive demonstration repository.

Classify each capability as:

- Verified and supported.
- Documented but not yet verified.
- Experimental.
- Unsupported.
- Restricted by enterprise configuration.
- Requiring further investigation.

Do not proceed with production architecture until critical integration assumptions have been validated or appropriate alternatives have been approved.

## Milestone 1: Application foundation

Implement foundational application architecture:

- VS Code extension infrastructure.
- Core domain models.
- Provider abstraction.
- Copilot integration.
- Configuration management.
- Local persistence.
- Session lifecycle management.
- Event handling.
- Basic native navigation.
- Automated testing infrastructure.

Demonstrate reliable creation, monitoring, and interaction with individual agent sessions.

## Milestone 2: Organization and project awareness

Implement:

- Organization management.
- Organizational isolation.
- Engineering standards.
- Instruction hierarchy.
- Project registration.
- Project profiles.
- AI-assisted project analysis.
- Project profile review.
- Context resolution.
- Project-specific instruction integration.
- Cross-project discovery tools.
- Authorized reference access.

Demonstrate that an agent working on one project can identify relevant functionality in another authorized project.

## Milestone 3: Agent and team management

Implement:

- Reusable agent profiles.
- Native custom agent integration.
- Engineering team management.
- Team-specific overrides.
- Visual team designer.
- Individual assignment management.
- Manual group assignments.
- Parallel agent sessions.
- Basic execution monitoring.
- Shared and isolated workspace configuration.

Demonstrate that the same engineering team can be assigned to multiple registered projects.

## Milestone 4: Automated orchestration

Implement:

- Structured assignment planning.
- AI-assisted task decomposition.
- Lead-agent delegation.
- Dependency-based scheduling.
- Sequential and parallel execution.
- Configurable agent communication.
- Context handoffs.
- Human tasks.
- Approval gates.
- Execution limits.
- Failure handling.
- Cancellation and retry behavior.

Demonstrate a multi-agent development assignment involving dependent and independent tasks.

## Milestone 5: Institutional knowledge management

Implement:

- Organizational and project knowledge.
- Knowledge discovery tools.
- Agent-generated knowledge proposals.
- Knowledge review interfaces.
- Approval and rejection.
- Knowledge provenance.
- Versioning.
- Project profile update proposals.
- Identification of potentially outdated knowledge.
- Shared organizational configuration.

Demonstrate that useful knowledge discovered during one project assignment can be approved and reused during a subsequent assignment.

## Milestone 6: Integration and stabilization

Complete:

- Worktree lifecycle management.
- Dependency-aware artifact handoffs.
- Developer intervention.
- Manual development workflows.
- Execution recovery.
- Native Copilot interoperability.
- Implementation review and acceptance.
- Security validation.
- End-to-end integration testing.
- Performance testing.
- Accessibility.
- Error handling.
- Installation and packaging.
- User documentation.

Validate the complete MVP acceptance scenario.

# 29. Testing and quality requirements

Develop a comprehensive testing strategy as part of the architecture.

Consider:

- Domain model unit tests.
- Configuration validation.
- Instruction resolution tests.
- Dependency graph validation.
- Scheduler tests.
- Concurrency limit tests.
- Execution state machine tests.
- Approval enforcement tests.
- Provider integration tests.
- Session event processing tests.
- Reconnection and recovery tests.
- Git and worktree integration tests.
- Organizational isolation tests.
- Cross-project permission tests.
- Knowledge approval tests.
- Persistence and migration tests.
- Webview component tests.
- End-to-end extension tests.

Use deterministic test doubles for provider behavior where practical.

Maintain separate live-provider integration tests for capabilities that cannot be adequately verified through mocks.

Do not require paid model interactions for every routine automated test.

Define security-focused test scenarios, including attempts to access unrelated organizations, unauthorized repositories, restricted tools, and unapproved knowledge.

Test behavior when agents fail, disconnect, produce invalid structured output, request unsupported operations, or generate conflicting implementation plans.

# 30. End-to-end MVP acceptance scenario

The MVP should demonstrate the following complete development workflow.

A developer creates an organization and configures its engineering standards.

The developer registers several existing software projects.

AI agents analyze the registered projects and propose structured project profiles.

The developer reviews and approves those profiles.

The developer creates reusable agent profiles for a software architect, backend engineers, frontend engineers, a test engineer, and a reviewer.

The developer assembles these agents into a persistent engineering team.

The developer registers or selects a target project and assigns a substantial development objective to the team.

The lead agent:

- Reviews relevant organizational standards.
- Investigates project-specific instructions.
- Discovers related projects.
- Identifies reusable implementations.
- Evaluates existing integrations.
- Proposes an architecture.
- Defines implementation tasks.
- Identifies dependencies.
- Assigns appropriate team members.
- Establishes relevant acceptance criteria.

The developer reviews and modifies the proposed plan.

After approval, the application starts eligible tasks.

Independent implementation tasks execute concurrently in appropriate workspaces.

Agents communicate where permitted and transfer relevant context and artifacts.

Dependent tasks begin only when required prerequisites have been satisfied.

During execution, the developer can:

- Observe activity.
- Respond to questions.
- Submit follow-up instructions.
- Open native Copilot interactions where supported.
- Modify code manually.
- Approve or reject proposed actions.
- Redirect or cancel work.

Completed implementation work is reviewed and validated.

The developer accepts or rejects the resulting changes.

Agents propose useful additions or corrections to organizational and project knowledge discovered during implementation.

The developer reviews and approves appropriate knowledge proposals.

The same engineering team is subsequently assigned to a different project.

The team can discover and reuse the previously approved organizational knowledge without requiring the original conversation history.

This scenario should demonstrate that the product behaves like a persistent, organization-aware engineering team rather than a collection of unrelated AI coding sessions.

# 31. Expected planning deliverables

Before implementing production functionality, create a set of organized Markdown planning documents within a `/docs` directory.

The documents should cover the following areas.

## 31.1 Product requirements

- Product vision.
- Product positioning.
- Functional requirements.
- User roles.
- Core use cases.
- MVP scope.
- Deferred functionality.
- Acceptance criteria.

## 31.2 Technical research

- Current VS Code capabilities.
- Copilot integration mechanisms.
- Agent Host Protocol.
- Copilot SDK.
- Native session interoperability.
- Custom agent support.
- Cross-session communication.
- Tool and MCP integration.
- Authentication.
- Licensing.
- Enterprise policies.
- Technical limitations.
- Official references.

Include documentation links, relevant SDK or API versions, and dates of verification.

## 31.3 Capability and feasibility matrix

Evaluate proposed features against available integration mechanisms.

For each important capability, document:

- Required behavior.
- Relevant API or integration mechanism.
- Verification status.
- Known limitations.
- Potential alternatives.
- Risks.
- Whether the limitation affects the MVP.

## 31.4 System architecture

- Recommended architecture.
- Architectural alternatives.
- Component responsibilities.
- Component relationships.
- Process boundaries.
- Provider abstraction.
- Integration architecture.
- Data flow.
- Future portability.
- Architectural trade-offs.

Include appropriate diagrams.

## 31.5 Domain and persistence design

- Domain entities.
- Entity relationships.
- Configuration schemas.
- Persistence strategy.
- Versioning.
- Schema migrations.
- Organizational isolation.
- Shared versus local configuration.
- Runtime state management.

## 31.6 Execution and orchestration design

- Task lifecycle.
- Assignment lifecycle.
- Execution lifecycle.
- Session lifecycle.
- Dependency scheduling.
- Concurrency.
- Lead-agent coordination.
- Communication.
- Context handoffs.
- Approval gates.
- Failure handling.
- Recovery.
- Human participation.

Include state machine and sequence diagrams where useful.

## 31.7 Organizational knowledge design

- Engineering standards.
- Instruction precedence.
- Project catalog.
- Project profiles.
- Cross-project discovery.
- Knowledge retrieval.
- Knowledge proposals.
- Approval.
- Provenance.
- Verification and updates.
- Security considerations.

## 31.8 User experience design

- Information architecture.
- Navigation.
- Agent management.
- Team designer.
- Assignment creation.
- Planning and approval.
- Active execution management.
- Agent interaction.
- Project management.
- Knowledge management.
- Native VS Code integration.

Include conceptual layouts or wireframes where useful.

## 31.9 Git and workspace design

- Workspace strategies.
- Worktree lifecycle.
- Branch management.
- Environment setup.
- Manual intervention.
- Context and artifact handoffs.
- Integration approval.
- Conflict handling.
- Cleanup.
- Security limitations.

## 31.10 Security and enterprise design

- Authentication.
- Enterprise policy compatibility.
- Permission boundaries.
- Organizational isolation.
- Sensitive information handling.
- Tool execution.
- Communication restrictions.
- Workspace access.
- Prompt injection considerations.
- Local persistence.
- Auditability.
- Threat modeling.

## 31.11 Testing strategy

- Unit testing.
- Integration testing.
- Provider test doubles.
- Live-provider validation.
- Security testing.
- End-to-end testing.
- Recovery testing.
- Acceptance criteria.

## 31.12 Technical proof-of-concept plan

- Hypotheses.
- Integration mechanisms to investigate.
- Proposed experiments.
- Required environments.
- Acceptance criteria.
- Expected evidence.
- Failure conditions.
- Alternative approaches.
- Go or no-go decision criteria.

## 31.13 Implementation plan

- Proposed repository structure.
- Project and package organization.
- Development milestones.
- Implementation tasks.
- Dependencies.
- Parallel development opportunities.
- Risks.
- Acceptance criteria.
- Testing requirements.
- Architectural decisions requiring approval.

Keep these documents consistent and avoid unnecessary duplication.

Use a central documentation index.

Maintain architectural decision records for significant decisions.

# 32. Final planning instructions

Begin by researching the available Copilot integration mechanisms.

The most important initial question is whether we can manage native coding agent sessions while preserving Copilot's existing harness, authentication, tools, and development experience.

Do not assume that every capability described in this document is currently supported.

Identify the smallest technical proof of concept capable of validating the critical assumptions.

The proof of concept should validate real session interaction and concurrent execution before substantial user interface development begins.

Prioritize resolving technical risks in the following general order:

1. Preserving the native Copilot harness.
2. Supported authentication and enterprise compatibility.
3. Programmatic session creation and interaction.
4. Concurrent session execution.
5. Workspace isolation.
6. Session event visibility and recovery.
7. Native Copilot interoperability.
8. Organizational context and custom tool integration.
9. Agent communication and delegation.
10. Dependency-aware coordination.

If a critical requirement cannot be satisfied through supported mechanisms, present the alternatives and their product implications.

Do not sacrifice the core product vision without explicit approval.

At the end of the planning phase, provide a concise summary of:

- Recommended architecture.
- Verified technical capabilities.
- Remaining assumptions.
- Critical risks.
- Significant architectural decisions.
- Proposed proof of concept.
- Recommended implementation sequence.
- Decisions requiring developer approval.

Do not implement production functionality or execute the proof of concept until the research and planning deliverables have been reviewed and approved.
