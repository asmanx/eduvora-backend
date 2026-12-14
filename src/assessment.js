export function toAssessment(
  row,
  {
    questions = [],
    attachments = [],
    includeAnswerKey = false,
    participantCount = 0,
    submissionCount = 0,
  } = {},
) {
  return {
    id: row.id,
    classId: row.class_id,
    authorId: row.author_id,
    type: row.type,
    title: row.title,
    description: row.description,
    instruction: row.instruction,
    status: row.status,
    durationMinutes: row.duration_minutes,
    attemptLimit: row.attempt_limit,
    assignmentPoints: row.assignment_points,
    dueDate: row.due_date,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    participantCount,
    submissionCount,
    questions: questions.map((question) => {
      const options = question.options ?? [];
      const correctOptionIndex = options.findIndex(
        (option) => option.is_correct === true,
      );

      return {
        id: question.id,
        prompt: question.prompt,
        type: question.type === 'multiple_choice'
          ? 'multipleChoice'
          : 'essay',
        points: question.points,
        options: options.map((option) => ({
          id: option.id,
          text: option.text,
          ...(includeAnswerKey
            ? { isCorrect: option.is_correct === true }
            : {}),
        })),
        ...(includeAnswerKey && question.type === 'multiple_choice'
          ? { correctOptionIndex }
          : {}),
      };
    }),
    attachments: attachments.map((attachment) => ({
      id: attachment.id,
      name: attachment.name,
      mimeType: attachment.mime_type,
      sizeBytes: Number(attachment.size_bytes),
      createdAt: attachment.created_at,
    })),
  };
}

export function toSubmission(row, answers = [], attachments = []) {
  return {
    id: row.id,
    assessmentId: row.assessment_id,
    studentId: row.student_id,
    studentUsername: row.student_username,
    studentName: row.student_name,
    attemptNumber: row.attempt_number,
    submittedAt: row.submitted_at,
    responseText: row.response_text,
    autoEarnedPoints: row.auto_earned_points,
    autoMaximumPoints: row.auto_maximum_points,
    assignmentScore: row.assignment_score,
    assignmentFeedback: row.assignment_feedback,
    assignmentGradedAt: row.assignment_graded_at,
    answers: answers.map((answer) => ({
      id: answer.id,
      questionId: answer.question_id,
      selectedOptionId: answer.selected_option_id,
      essayAnswer: answer.essay_answer,
      earnedPoints: answer.earned_points,
      feedback: answer.feedback,
      gradedAt: answer.graded_at,
    })),
    attachments: attachments.map((attachment) => ({
      id: attachment.id,
      name: attachment.name,
      mimeType: attachment.mime_type,
      sizeBytes: Number(attachment.size_bytes),
      createdAt: attachment.created_at,
    })),
  };
}
