# context: Phase 4 daemon, the human answer is persisted, then the agent is woken
# origin: #177
@feature:answer-delivery
Feature: Answer delivery: the answer is written to responses.jsonl, then the waiting agent is woken
  The daemon appends the human answer to the worktree's responses.jsonl through one confined writer, before any wake is sent. When no agent works on the worktree the answer is only persisted.

  @scenario:S1
  Scenario Outline: An answer on a worktree with no agent is appended to responses.jsonl and no wake is sent
    Given a worktree whose responses.jsonl <state>
    And the host has no agent on that worktree
    When the human answers "dev-a-1" with "Use option B"
    Then responses.jsonl holds one new line with the id "dev-a-1", the clock time and the answer "Use option B"
    And the earlier lines of responses.jsonl are unchanged byte for byte
    And the reply is "answered"
    And no send is recorded

    Examples:
      | state               |
      | is absent           |
      | already has 2 lines |
