import { ApiEndpoints } from '@core/services/api-endpoints';

/**
 * Development build (`ng serve`, `ng build --configuration development`, and
 * the unit tests): Identity run locally (`./mvnw spring-boot:run
 * -Dspring-boot.run.profiles=dev`, port 8080 in its `application.yml`).
 */
export const environment: { readonly api: ApiEndpoints } = {
  api: {
    identity: 'http://localhost:8080',
  },
};
