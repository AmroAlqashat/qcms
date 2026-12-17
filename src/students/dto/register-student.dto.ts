import { FormAnswers } from '../../forms/dto/form-answers.decorator';

// Every answer, fixed fields included, comes from the one Form.io form.
export class RegisterStudentDto {
  @FormAnswers()
  formAnswers!: Record<string, unknown>;
}
