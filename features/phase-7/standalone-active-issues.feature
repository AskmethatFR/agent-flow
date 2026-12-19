# origin: #286
@feature:standalone-active-issues
Feature: Discover and show active issue attention standalone
  @scenario:S1
  Scenario: Standalone discovery lists only current-project active issues without host locations
    Given outside Paseo, the current project has two active issues with sentinel path and repository URL descriptors, plus another-project and completed issues
    When the operator opens standalone Agent Flow
    Then only the two active issue titles and their attention states are listed, with neither sentinel

  @scenario:S2
  Scenario: Standalone discovery caps the list and counts omissions
    Given twenty-one active issues in the current project
    When the operator opens standalone Agent Flow
    Then twenty issues are listed and "Active issues not shown: 1" appears

  @scenario:S3
  Scenario: Denied standalone enumeration falls back to the current workspace
    Given the standalone host denies project enumeration and the current workspace has a readable active issue
    When the operator opens standalone Agent Flow
    Then only that issue is listed with "Current workspace only"

  @scenario:S4
  Scenario: Every listed issue shows attention with unknown taking precedence
    Given four active issues outside Paseo: one progressing, one waiting on you with a looping step, one looping without blocking input, and one with failed host status, snapshot error, unreadable requests and omitted requests plus blocking input and a looping step
    When the operator opens standalone Agent Flow
    Then all four stay listed as "Progressing", "Waiting on you", "Looping" and "Unknown" respectively

  @scenario:S5
  Scenario: Attention refreshes when unknown evidence becomes readable
    Given standalone Agent Flow lists an active issue as "Unknown"
    When its run data becomes readable with a pending blocking request
    Then without reopening, that issue remains listed as "Waiting on you"
