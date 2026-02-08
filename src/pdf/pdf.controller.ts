import {
    BadRequestException,
    Body,
    Controller,
    Post,
    UploadedFile,
    UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { PdfService } from './pdf.service';

@Controller('resume')
export class PdfController {
    constructor(private readonly pdfService: PdfService) {}

    @Post('review')
    @UseInterceptors(FileInterceptor('file'))
    async review(
        @UploadedFile() file: Express.Multer.File,
        @Body('targetRole') targetRole?: string,
    ) {
        if (!file) {
            throw new BadRequestException(
                'Upload a PDF or DOCX file using the `file` field.',
            );
        }

        return this.pdfService.reviewResume(file, targetRole);
    }
}
