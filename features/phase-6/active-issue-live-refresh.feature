# origin: #282
@feature:active-issue-live-refresh
Feature: Active issue live refresh
  The active issue strip polls every two seconds so each issue's attention and presence stay current without reopening the panel.

  @scenario:S1
  Scenario: Polling within bound refreshes attention
    Given the panel is open with twenty active issues and discovery rounds complete within two seconds
    When one issue starts waiting on you
    Then the next two-second poll shows "Waiting on you" without reopening the panel

  @scenario:S2
  Scenario: Polling removes an expired issue
    Given the panel is open with an active issue whose plan has an unfinished step
    When the issue's last unfinished plan step is marked "done"
    Then the next two-second poll no longer lists that issue

  @scenario:S3
  Scenario Outline: Bound failure expires polling until workspace change
    Given the panel is polling active issues
    When <bound failure>
    Then later attention arrives by push refresh, with no polling before the workspace changes

    Examples:
      | bound failure |
      | elapsed discovery exceeds two seconds |
      | discovery returns twenty entries and reports one omitted active issue |

  @scenario:S4
  Scenario: Push refresh removes an expired issue
    Given polling has expired and push refresh is active for an issue with an unfinished plan step
    When a push refresh reports every plan step "done"
    Then the strip no longer lists that issue
