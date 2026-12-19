# origin: #279
@feature:active-issue-strip
Feature: Active issue strip
  @scenario:S2
  Scenario Outline: Partial and empty scope are labelled
    Given <discovery result>
    When the operator opens the Agent Flow panel
    Then the strip shows <scope evidence>
    Examples:
      | discovery result | scope evidence |
      | denied enumeration with readable current workspace snapshot | only that issue, labelled "Current workspace only" |
      | denied enumeration with no readable current workspace snapshot | "Current workspace only" and no issue row |
      | twenty returned active issues and one omitted active issue | all twenty rows and "Active issues not shown: 1" |
      | successful enumeration with no active issue | "No active issues." and no partial-scope label |
