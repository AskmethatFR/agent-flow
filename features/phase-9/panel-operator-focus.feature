# context: Panel operator focus
# origin: #401, #403
@feature:panel-operator-focus
Feature: Keep operator attention and answering usable

  @scenario:S7
  Scenario: One tap sends an answer while the phone keyboard is open
    Given a phone with its keyboard open and a valid answer entered
    When the operator taps Send once
    Then one answer is saved and its reply is shown
