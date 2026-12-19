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
