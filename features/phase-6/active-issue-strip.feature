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

  @scenario:S3
  Scenario Outline: Errors stay visible as safe plain text
    Given <failure>
    When the operator opens the Agent Flow panel
    Then <visible outcome>
    Examples:
      | failure | visible outcome |
      | an issue snapshot with a plan.json error | the issue stays listed with its "plan.json · malformed" error row |
      | discovery refused for an unknown current workspace | "Agent Flow cannot read this workspace." |
      | discovery transport rejecting with secret detail | "Active issues could not be loaded." and no secret detail |
      | hostile issue title and error text | control characters stripped, text bounded to 200 code points, issue and error still readable |
