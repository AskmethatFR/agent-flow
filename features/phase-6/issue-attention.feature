# origin: #275
@feature:issue-attention
Feature: Attention state of an active issue
  A readable active issue carries the attention state core computes from its host status, its visible requests and its looping steps.

  @scenario:S1
  Scenario Outline: Readable issues follow attention precedence
    Given a readable active issue with <signals>
    When the operator asks for active issue attention
    Then the issue's attention is <state>
    Examples:
      | signals                                                           | state          |
      | host status attention, only non-blocking requests, no looping step | progressing    |
      | host status needs_input and a looping step                        | waiting on you |
      | a visible pending blocking request and a looping step            | waiting on you |
      | no blocking input and a looping step                              | looping        |

  @scenario:S4
  Scenario Outline: Missing or unreadable evidence is unknown
    Given an active issue with <evidence>
    When the operator asks for active issue attention
    Then the issue's attention is "unknown"
    Examples:
      | evidence                                                        |
      | host status failed with blocking input and a looping step      |
      | a snapshot error with a looping step                           |
      | unreadable requests with a looping step                        |
      | omitted pending requests                                       |
