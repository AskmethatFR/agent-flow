# context: Active issue following
# origin: #326, #332
@feature:plain-agent-follow
Feature: Follow a plain agent from what the host and runtime already expose

  @scenario:S4
  Scenario: Agent Flow neither writes into the worktree nor instructs the agent
    Given a plain agent run that launched a sub-agent, asked a question and requested a permission
    When the run ends
    Then git status of the worktree shows no file created or changed by Agent Flow and the agent's launch configuration holds no Agent Flow rule, hook or instruction
