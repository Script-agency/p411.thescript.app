import { Controller, Get } from '@nestjs/common';

import { Public } from '../auth/access.decorators';
import { CategoriesService, type CategoryResponse } from './categories.service';

@Controller('categories')
@Public()
export class CategoriesController {
  constructor(private readonly categories: CategoriesService) {}

  @Get()
  list(): Promise<{ items: CategoryResponse[] }> {
    return this.categories.listTree();
  }
}
