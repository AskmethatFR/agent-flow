# context: Phase 3 exit, verified facts on a real issue, run by QA by hand
# origin: #116
@feature:verified-facts-e2e @manual
Feature: Verified facts on a real issue end to end
  Phase 3 is done when verified and declared facts can be checked on a real issue from the panel.

  @scenario:S1
  Scenario: A real issue shows verified and declared facts on every completed step
    Given a real issue is worked end to end with at least one completed step that ran vitest, cucumber-js or StrykerJS
    And at least one completed step ran no test or mutation tool
    When I open the detail of every completed step from the Agent Flow panel
    Then every completed step that ran a test or mutation tool lists at least one Verified fact with its source
    And Verified and Declared facts are visibly apart by badge
    And every completed step that ran no test or mutation tool lists no Verified fact and says it ran no test or mutation tool
