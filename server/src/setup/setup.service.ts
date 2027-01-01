import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable
} from '@nestjs/common';
import crypto from 'crypto';
import { AdminService } from 'server/admin/admin.service';
import { AuthService } from 'server/auth/auth.service';
import { logger } from 'server/common/logger';
import { UserService } from 'server/user/user.service';
import { SetupInfoDto } from './dto/setup-info.dto';
import { SetupRequestDto } from './dto/setup-request.dto';

const sha256 = (value: string): Buffer => crypto.createHash('sha256').update(value).digest();

@Injectable()
export class SetupService {
  constructor(
    private adminService: AdminService,
    private authService: AuthService,
    private userService: UserService
  ) {}

  async logTokenIfRequired(): Promise<void> {
    if (await this.userService.hasAdmin()) return;

    const token = process.env.VIEWTUBE_SETUP_TOKEN
      ? 'the value of VIEWTUBE_SETUP_TOKEN'
      : process.env.VIEWTUBE_GENERATED_SETUP_TOKEN;
    logger.warn(`This server has no admin yet. Open /setup in your browser. Setup token: ${token}`);
  }

  async checkToken(token: string): Promise<SetupInfoDto> {
    await this.assertSetupAllowed(token);

    return { hasUsers: await this.userService.hasUsers() };
  }

  async completeSetup(setup: SetupRequestDto): Promise<void> {
    await this.assertSetupAllowed(setup.token);

    const {
      username,
      password,
      existingAccount,
      registrationEnabled,
      requireLoginEverywhere,
      visitorLimit
    } = setup;

    if (existingAccount) {
      if (!(await this.authService.validateUser(username, password))) {
        throw new BadRequestException('Invalid username or password');
      }
    } else {
      await this.userService.create({ username, password });
    }

    await this.adminService.saveServerSettings({
      registrationEnabled,
      requireLoginEverywhere,
      visitorLimit
    });
    await this.userService.grantAdmin(username);
    await this.adminService.publishInstanceState();
  }

  private async assertSetupAllowed(token: string): Promise<void> {
    if (await this.userService.hasAdmin()) {
      throw new ConflictException('This server is already set up');
    }

    const expectedToken =
      process.env.VIEWTUBE_SETUP_TOKEN || process.env.VIEWTUBE_GENERATED_SETUP_TOKEN;

    if (!crypto.timingSafeEqual(sha256(token), sha256(expectedToken))) {
      throw new ForbiddenException('The setup token is incorrect');
    }
  }
}
